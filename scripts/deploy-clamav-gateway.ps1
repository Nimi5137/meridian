param(
  [string]$ProjectId = "",
  [string]$Region = "europe-west1"
)

$ErrorActionPreference = "Stop"

# Windows PowerShell 5.1 promotes native stderr text to PowerShell errors.
# gcloud emits some informational metadata on stderr even when a command
# succeeds (for example, Artifact Registry encryption details). Keep that
# stream out of PowerShell's terminating error pipeline and rely on the
# native exit code for success/failure.
$script:GcloudExitCode = 0
function Invoke-Gcloud {
  param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$GcloudArgs
  )

  $previousErrorActionPreference = $ErrorActionPreference
  $stderrPath = [System.IO.Path]::GetTempFileName()
  try {
    $ErrorActionPreference = "Continue"
    $output = & $script:Gcloud @GcloudArgs 2> $stderrPath
    $script:GcloudExitCode = $LASTEXITCODE
    $stderr = [System.IO.File]::ReadAllText($stderrPath)
  }
  finally {
    if (Test-Path -LiteralPath $stderrPath) {
      Remove-Item -LiteralPath $stderrPath -Force -ErrorAction SilentlyContinue
    }
    $ErrorActionPreference = $previousErrorActionPreference
  }

  # Suppress informational stderr on successful commands, but preserve the
  # actual gcloud diagnostics when a native command fails.
  if ($script:GcloudExitCode -ne 0) {
    Write-Host "gcloud exited with code $($script:GcloudExitCode)." -ForegroundColor Red
    if ($output) {
      Write-Host "gcloud standard output:" -ForegroundColor Red
      foreach ($line in $output) { Write-Host $line -ForegroundColor Red }
    }
    if (-not [string]::IsNullOrWhiteSpace($stderr)) {
      Write-Host "gcloud error output:" -ForegroundColor Red
      Write-Host $stderr -ForegroundColor Red
    }
  }

  return $output
}

# Prefer the Windows command shim so PowerShell execution policies do not block gcloud.ps1.
$GcloudCommandInfo = Get-Command -Name "gcloud.cmd" -CommandType Application -ErrorAction SilentlyContinue
if ($GcloudCommandInfo) {
  $GcloudCommand = $GcloudCommandInfo.Source
} else {
  $GcloudCommand = Join-Path $env:LOCALAPPDATA "Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd"
  if (-not (Test-Path -LiteralPath $GcloudCommand -PathType Leaf)) {
    throw "Google Cloud CLI was not found. Install the Cloud SDK or add gcloud.cmd to PATH."
  }
}
$script:Gcloud = $GcloudCommand

if (-not $ProjectId) {
  $ProjectId = (Invoke-Gcloud config get-value project).Trim()
}
if (-not $ProjectId) {
  throw "No Google Cloud project selected. Set it in gcloud or pass -ProjectId."
}

# Validate values before inserting them into the Cloud Run YAML or image URI.
if ($ProjectId -notmatch '^[a-z][a-z0-9-]{4,28}[a-z0-9]$') {
  throw "ProjectId must be a valid Google Cloud project ID (6-30 lowercase letters, digits or hyphens; start with a letter)."
}
if ($Region -notmatch '^[a-z]+(?:-[a-z]+)+[0-9]+$') {
  throw "Region must be a Google Cloud region such as europe-west1 or northamerica-northeast1."
}

Write-Host "Looking up the Google Cloud project number required by Cloud Run service YAML..."
$ProjectNumber = (Invoke-Gcloud projects describe $ProjectId --format="value(projectNumber)").Trim()
if (-not $ProjectNumber -or $ProjectNumber -notmatch '^\d+$') {
  throw "Could not retrieve a valid Google Cloud project number for project '$ProjectId'."
}

Write-Host "Enabling the APIs required for deployment..."
$RequiredApis = @(
  "run.googleapis.com",
  "artifactregistry.googleapis.com",
  "cloudbuild.googleapis.com",
  "secretmanager.googleapis.com",
  "iam.googleapis.com"
)
$EnableApiArgs = @("services", "enable") + $RequiredApis + @("--project", $ProjectId, "--quiet")
Invoke-Gcloud @EnableApiArgs
if ($script:GcloudExitCode -ne 0) { throw "Could not enable the Google Cloud APIs required by the scanner." }

$SecretName = "meridian-cv-scanner-token"
$ServiceName = "meridian-clamav-gateway"
$ImageTag = Get-Date -Format "yyyyMMddHHmmss"
$Image = "$($Region)-docker.pkg.dev/$($ProjectId)/meridian-services/clamav-gateway:$($ImageTag)"
$ServiceAccount = "meridian-cv-scanner@$($ProjectId).iam.gserviceaccount.com"

Write-Host "Checking the Artifact Registry Docker repository..."
$RepositoryName = "meridian-services"
$RepositoryFormatOutput = Invoke-Gcloud artifacts repositories describe $RepositoryName --location $Region --project $ProjectId --format="value(format)" --quiet
$RepositoryDescribeExitCode = $script:GcloudExitCode
$RepositoryFormat = [string]($RepositoryFormatOutput | Select-Object -First 1)
if ($RepositoryDescribeExitCode -ne 0) {
  Write-Host "Artifact Registry repository '$RepositoryName' was not found in '$Region'; creating it..."
  Invoke-Gcloud artifacts repositories create $RepositoryName --repository-format=docker --location $Region --description="Meridian CV scanner container images" --project $ProjectId --quiet
  if ($script:GcloudExitCode -ne 0) {
    throw "Could not create Artifact Registry repository '$RepositoryName' in '$Region'. Check billing and Artifact Registry permissions."
  }
  $RepositoryFormatOutput = Invoke-Gcloud artifacts repositories describe $RepositoryName --location $Region --project $ProjectId --format="value(format)" --quiet
  if ($script:GcloudExitCode -ne 0) {
    throw "Artifact Registry repository '$RepositoryName' was created but could not be verified."
  }
  $RepositoryFormat = [string]($RepositoryFormatOutput | Select-Object -First 1)
}
if ($RepositoryFormat.Trim() -ne "DOCKER") {
  throw "Artifact Registry repository '$RepositoryName' in '$Region' exists but is not a Docker repository."
}

$Image = "$($Region)-docker.pkg.dev/$($ProjectId)/$($RepositoryName)/clamav-gateway:$($ImageTag)"

Write-Host "Checking the required scanner secret..."
Invoke-Gcloud secrets describe $SecretName --project $ProjectId --quiet | Out-Null
if ($script:GcloudExitCode -ne 0) {
  throw "Create Secret Manager secret '$SecretName' and add a 64-character random token before deploying."
}

Write-Host "Checking that the scanner secret has an enabled version..."
$SecretVersionOutput = Invoke-Gcloud secrets versions list $SecretName --project $ProjectId --filter="state=ENABLED" --limit=1 --format="value(name)"
$SecretVersion = [string]($SecretVersionOutput | Select-Object -First 1)
if ([string]::IsNullOrWhiteSpace($SecretVersion)) {
  throw "Secret Manager secret '$SecretName' has no enabled version. Add the scanner token as version 1 before deploying."
}

Write-Host "Creating the dedicated runtime identity if it does not exist..."
Invoke-Gcloud iam service-accounts describe $ServiceAccount --project $ProjectId --quiet | Out-Null
if ($script:GcloudExitCode -ne 0) {
  Invoke-Gcloud iam service-accounts create meridian-cv-scanner --project $ProjectId --display-name "Meridian CV scanner runtime"
  if ($script:GcloudExitCode -ne 0) { throw "Could not create the scanner service account." }
}

Write-Host "Granting the runtime identity access to this one scanner secret..."
$SecretIamArgs = @(
  "secrets", "add-iam-policy-binding", $SecretName,
  "--project", $ProjectId,
  "--member", "serviceAccount:$ServiceAccount",
  "--role", "roles/secretmanager.secretAccessor",
  "--quiet"
)
Invoke-Gcloud @SecretIamArgs
if ($script:GcloudExitCode -ne 0) { throw "Could not grant Secret Manager access." }

Write-Host "Building the gateway image in Cloud Build..."
$BuildArgs = @(
  "builds", "submit",
  "--project", $ProjectId,
  "--region", $Region,
  "--tag", $Image,
  "services/clamav-gateway"
)
Invoke-Gcloud @BuildArgs
if ($script:GcloudExitCode -ne 0) { throw "Cloud Build failed; the Cloud Run service was not updated." }

Write-Host "Preparing the Cloud Run service configuration..."
$templatePath = Join-Path $PSScriptRoot "..\cloudrun\clamav\service.yaml"
$template = Get-Content -LiteralPath $templatePath -Raw
$rendered = $template.Replace("PROJECT_ID", $ProjectId).Replace("PROJECT_NUMBER", $ProjectNumber).Replace("PROJECT_REGION", $Region).Replace("IMAGE_TAG", $ImageTag)
$renderedPath = Join-Path $env:TEMP "meridian-clamav-service.yaml"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($renderedPath, $rendered, $utf8NoBom)

Write-Host "Deploying one bounded Cloud Run instance..."
$DeployArgs = @(
  "run", "services", "replace", $renderedPath,
  "--project", $ProjectId,
  "--region", $Region,
  "--quiet"
)
Invoke-Gcloud @DeployArgs
if ($script:GcloudExitCode -ne 0) { throw "Cloud Run deployment failed." }

Write-Host "Allowing HTTPS invocation at the platform layer; the gateway still requires its bearer token."
$InvokerArgs = @(
  "run", "services", "add-iam-policy-binding", $ServiceName,
  "--project", $ProjectId,
  "--region", $Region,
  "--member", "allUsers",
  "--role", "roles/run.invoker",
  "--quiet"
)
Invoke-Gcloud @InvokerArgs
if ($script:GcloudExitCode -ne 0) {
  throw "The service deployed, but public invocation could not be enabled. Check organization policy; do not add a TCP proxy or expose port 3310."
}

Write-Host ""
Write-Host "Deployment completed. Get the HTTPS origin with:"
Write-Host "gcloud run services describe $ServiceName --project $ProjectId --region $Region --format='value(status.url)'"
Write-Host "Set that URL as CV_SCANNER_URL in Railway staging and set the same secret value as CV_SCANNER_TOKEN."
Write-Host "The shared secret value is never printed by this script."
