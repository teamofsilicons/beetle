#include <dlfcn.h>
#include <sys/types.h>

// Whether the fence `pid` is in refuses it the service `name`: 1 yes, 0 no, -1 not known.
// `sandbox_check` takes the name after its dots, which Swift has no way to pass.
int beetle_refuses(pid_t pid, const char *name) {
    static int (*check)(pid_t, const char *, int, ...);
    static const int *quiet;
    if (!check) {
        quiet = dlsym(RTLD_DEFAULT, "SANDBOX_CHECK_NO_REPORT");
        check = (int (*)(pid_t, const char *, int, ...))dlsym(RTLD_DEFAULT, "sandbox_check");
    }
    if (!check || !quiet) return -1;
    return check(pid, "mach-lookup", 2 | *quiet, name); // 2: the name of a service anyone may ask for
}
