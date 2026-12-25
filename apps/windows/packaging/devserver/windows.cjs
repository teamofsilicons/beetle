// For the build machine only: the dev server asks who owns a folder as Linux and macOS answer it.
// On Windows every file says 0.
process.getuid ??= () => 0;
// Why it ended, should it end before the walk is over.
for (const s of ['SIGINT', 'SIGBREAK', 'SIGHUP']) process.on(s, () => console.error(`${new Date().toISOString()} ${s}`));
process.on('exit', (code) => console.error(`${new Date().toISOString()} ended with ${code} after ${Math.round(process.uptime())} s`));
