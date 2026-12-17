param(
  [string]$ProjectId = "",
  [string]$Region = "europe-west1"
)

$ErrorActionPreference = "Stop"

if (-not $ProjectId) {
  $ProjectId = (gcloud config get-value project 2>$null).Trim()
}
if (-not $ProjectId) {
  throw "No Google Cloud project selected. Set it in gcloud or pass -ProjectId."
}

Write-Host "Looking up the Google Cloud project number required by Cloud Run service YAML..."
$ProjectNumber = (gcloud projects describe $ProjectId --format="value(projectNumber)" 2>$null).Trim()
if (-not $ProjectNumber -or $ProjectNumber -notmatch '^\d+
$RequiredApis = @(
  "run.googleapis.com",
  "artifactregistry.googleapis.com",
  "cloudbuild.googleapis.com",
  "secretmanager.googleapis.com",
  "iam.googleapis.com"
)
& gcloud services enable @RequiredApis --project $ProjectId --quiet
if ($LASTEXITCODE -ne 0) { throw "Could not enable the Google Cloud APIs required by the scanner." }

$SecretName = "meridian-cv-scanner-token"
$ServiceName = "meridian-clamav-gateway"
$ImageTag = Get-Date -Format "yyyyMMddHHmmss"
$Image = "$Region-docker.pkg.dev/$ProjectId/meridian-services/clamav-gateway:$ImageTag"
$ServiceAccount = "meridian-cv-scanner@$ProjectId.iam.gserviceaccount.com"

Write-Host "Checking the required scanner secret..."
gcloud secrets describe $SecretName --project $ProjectId --quiet 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Create Secret Manager secret '$SecretName' and add a 64-character random token before deploying."
}

Write-Host "Checking that the scanner secret has an enabled version..."
$SecretVersionOutput = & gcloud secrets versions list $SecretName --project $ProjectId --filter="state=ENABLED" --limit=1 --format="value(name)" 2>$null
$SecretVersion = [string]($SecretVersionOutput | Select-Object -First 1)
if (-not $SecretVersion.Trim()) {
  throw "Secret Manager secret '$SecretName' has no enabled version. Add the scanner token as version 1 before deploying."
}

Write-Host "Creating the dedicated runtime identity if it does not exist..."
gcloud iam service-accounts describe $ServiceAccount --project $ProjectId --quiet 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  gcloud iam service-accounts create meridian-cv-scanner --project $ProjectId --display-name "Meridian CV scanner runtime"
  if ($LASTEXITCODE -ne 0) { throw "Could not create the scanner service account." }
}

Write-Host "Granting the runtime identity access to this one scanner secret..."
$SecretIamArgs = @(
  "secrets", "add-iam-policy-binding", $SecretName,
  "--project", $ProjectId,
  "--member", "serviceAccount:$ServiceAccount",
  "--role", "roles/secretmanager.secretAccessor",
  "--quiet"
)
& gcloud @SecretIamArgs
if ($LASTEXITCODE -ne 0) { throw "Could not grant Secret Manager access." }

Write-Host "Building the gateway image in Cloud Build..."
$BuildArgs = @(
  "builds", "submit",
  "--project", $ProjectId,
  "--region", $Region,
  "--tag", $Image,
  "services/clamav-gateway"
)
& gcloud @BuildArgs
if ($LASTEXITCODE -ne 0) { throw "Cloud Build failed; the Cloud Run service was not updated." }

Write-Host "Preparing the Cloud Run service configuration..."
$templatePath = Join-Path $PSScriptRoot "..\cloudrun\clamav\service.yaml"
$template = Get-Content -LiteralPath $templatePath -Raw
$rendered = $template.Replace("PROJECT_ID", $ProjectId).Replace("PROJECT_NUMBER", $ProjectNumber).Replace("IMAGE_TAG", $ImageTag)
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
& gcloud @DeployArgs
if ($LASTEXITCODE -ne 0) { throw "Cloud Run deployment failed." }

Write-Host "Allowing HTTPS invocation at the platform layer; the gateway still requires its bearer token."
$InvokerArgs = @(
  "run", "services", "add-iam-policy-binding", $ServiceName,
  "--project", $ProjectId,
  "--region", $Region,
  "--member", "allUsers",
  "--role", "roles/run.invoker",
  "--quiet"
)
& gcloud @InvokerArgs
if ($LASTEXITCODE -ne 0) {
  throw "The service deployed, but public invocation could not be enabled. Check organization policy; do not add a TCP proxy or expose port 3310."
}

Write-Host ""
Write-Host "Deployment completed. Get the HTTPS origin with:"
Write-Host "gcloud run services describe $ServiceName --project $ProjectId --region $Region --format='value(status.url)'"
Write-Host "Set that URL as CV_SCANNER_URL in Railway staging and set the same secret value as CV_SCANNER_TOKEN."
Write-Host "The shared secret value is never printed by this script."
) {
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
& gcloud services enable @RequiredApis --project $ProjectId --quiet
if ($LASTEXITCODE -ne 0) { throw "Could not enable the Google Cloud APIs required by the scanner." }

$SecretName = "meridian-cv-scanner-token"
$ServiceName = "meridian-clamav-gateway"
$ImageTag = Get-Date -Format "yyyyMMddHHmmss"
$Image = "$Region-docker.pkg.dev/$ProjectId/meridian-services/clamav-gateway:$ImageTag"
$ServiceAccount = "meridian-cv-scanner@$ProjectId.iam.gserviceaccount.com"

Write-Host "Checking the required scanner secret..."
gcloud secrets describe $SecretName --project $ProjectId --quiet 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Create Secret Manager secret '$SecretName' and add a 64-character random token before deploying."
}

Write-Host "Creating the dedicated runtime identity if it does not exist..."
gcloud iam service-accounts describe $ServiceAccount --project $ProjectId --quiet 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  gcloud iam service-accounts create meridian-cv-scanner --project $ProjectId --display-name "Meridian CV scanner runtime"
  if ($LASTEXITCODE -ne 0) { throw "Could not create the scanner service account." }
}

Write-Host "Granting the runtime identity access to this one scanner secret..."
$SecretIamArgs = @(
  "secrets", "add-iam-policy-binding", $SecretName,
  "--project", $ProjectId,
  "--member", "serviceAccount:$ServiceAccount",
  "--role", "roles/secretmanager.secretAccessor",
  "--quiet"
)
& gcloud @SecretIamArgs
if ($LASTEXITCODE -ne 0) { throw "Could not grant Secret Manager access." }

Write-Host "Building the gateway image in Cloud Build..."
$BuildArgs = @(
  "builds", "submit",
  "--project", $ProjectId,
  "--region", $Region,
  "--tag", $Image,
  "services/clamav-gateway"
)
& gcloud @BuildArgs
if ($LASTEXITCODE -ne 0) { throw "Cloud Build failed; the Cloud Run service was not updated." }

Write-Host "Preparing the Cloud Run service configuration..."
$templatePath = Join-Path $PSScriptRoot "..\cloudrun\clamav\service.yaml"
$template = Get-Content -LiteralPath $templatePath -Raw
$rendered = $template.Replace("PROJECT_ID", $ProjectId).Replace("IMAGE_TAG", $ImageTag)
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
& gcloud @DeployArgs
if ($LASTEXITCODE -ne 0) { throw "Cloud Run deployment failed." }

Write-Host "Allowing HTTPS invocation at the platform layer; the gateway still requires its bearer token."
$InvokerArgs = @(
  "run", "services", "add-iam-policy-binding", $ServiceName,
  "--project", $ProjectId,
  "--region", $Region,
  "--member", "allUsers",
  "--role", "roles/run.invoker",
  "--quiet"
)
& gcloud @InvokerArgs
if ($LASTEXITCODE -ne 0) {
  throw "The service deployed, but public invocation could not be enabled. Check organization policy; do not add a TCP proxy or expose port 3310."
}

Write-Host ""
Write-Host "Deployment completed. Get the HTTPS origin with:"
Write-Host "gcloud run services describe $ServiceName --project $ProjectId --region $Region --format='value(status.url)'"
Write-Host "Set that URL as CV_SCANNER_URL in Railway staging and set the same secret value as CV_SCANNER_TOKEN."
Write-Host "The shared secret value is never printed by this script."
