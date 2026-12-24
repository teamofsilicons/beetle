// For the build machine only: the dev server asks who owns a folder as Linux and macOS answer it.
// On Windows every file says 0.
process.getuid ??= () => 0;
