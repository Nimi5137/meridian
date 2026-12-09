import {defineConfig} from 'vitest/config';
import {fileURLToPath} from 'node:url';
export default defineConfig({oxc:{jsx:'react-jsx'},resolve:{alias:{'@':fileURLToPath(new URL('./src',import.meta.url))}},test:{exclude:['**/node_modules/**','**/dist/**','**/.{idea,git,cache,output,temp}/**','recovery-06zc/**','checkpoints/**']}});
