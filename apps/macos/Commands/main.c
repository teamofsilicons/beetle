// Answers to macOS for the commands silicons run. Beetle starts it apart from itself (Kit/Proc.swift), so a folder,
// a disk or another app a command wants is asked about, and allowed, for this small app: never for Beetle, whose
// screen and control permissions a command must not have.
//
// It is given the command as its arguments. It starts it standing still, as the leader of a session of its own, says
// its number on descriptor 3 (or, below zero, why it could not), waits for it, and ends the way the command did.
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

int main(int argc, char **argv) {
    if (argc < 2 || fcntl(3, F_SETFD, FD_CLOEXEC) != 0) return 64;
    // Beetle may be gone before it hears the number: that must not end this first.
    signal(SIGPIPE, SIG_IGN);

    posix_spawnattr_t attr;
    posix_spawn_file_actions_t acts;
    posix_spawnattr_init(&attr);
    posix_spawn_file_actions_init(&acts);
    posix_spawnattr_setflags(&attr, POSIX_SPAWN_SETSID | POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_START_SUSPENDED);
    sigset_t all, none;
    sigfillset(&all);
    sigemptyset(&none);
    posix_spawnattr_setsigdefault(&attr, &all);
    posix_spawnattr_setsigmask(&attr, &none);
    for (int fd = 0; fd < 3; fd++) posix_spawn_file_actions_addinherit_np(&acts, fd);

    pid_t pid = 0;
    int rc = posix_spawn(&pid, argv[1], &acts, &attr, argv + 1, environ);
    pid_t said = rc ? -rc : pid;
    ssize_t n;
    while ((n = write(3, &said, sizeof said)) < 0 && errno == EINTR) {}
    close(3);
    if (rc) return 126;
    if (n != sizeof said) kill(pid, SIGKILL);

    // The command's input and output are its own: held here too, neither would be seen to close.
    int nothing = open("/dev/null", O_RDWR);
    if (nothing >= 0) {
        for (int fd = 0; fd < 3; fd++) dup2(nothing, fd);
        if (nothing > 2) close(nothing);
    }

    int st = 0;
    while (waitpid(pid, &st, 0) < 0) if (errno != EINTR) return 127;
    if (!WIFSIGNALED(st)) return WEXITSTATUS(st);
    int sig = WTERMSIG(st);
    struct rlimit no = {0, 0};
    setrlimit(RLIMIT_CORE, &no);
    signal(sig, SIG_DFL);
    sigprocmask(SIG_SETMASK, &none, NULL);
    kill(getpid(), sig);
    _exit(128 + sig);
}
