// node-pty is an optionalDependency (Windows-only pseudo-TTY spawn). The Linux Docker image
// intentionally omits it (see Dockerfile) since spawnClaudeLinux is used there instead — this
// ambient declaration lets `claudeActor.ts` type-check without the package being installed.
declare module 'node-pty';
