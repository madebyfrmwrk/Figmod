// figmod-launch: becomes the program it is given, as a program macOS holds responsible for
// itself.
//
//   figmod-launch <executable> [argument…]
//
// macOS holds one process responsible for all that it starts: its privacy prompts and blocks
// name that one. Figma started by the proxy is Figmod's in that sense, so when Figma changes
// an app on the Mac (its own, after an update), the user is told Figmod was prevented from
// doing it. Started through this, Figma answers for itself, as when it is opened from the Dock.
//
// The program takes this one's place: the same process, with the same files open. The proxy
// keeps its pipe to Figma, and Figma goes when the proxy does, as before.

#include <spawn.h>
#include <stdio.h>
#include <string.h>
#include <sysexits.h>

// From <spawn_private.h>, which the SDK does not carry. It is what the system's own launchers
// and Chromium's call.
extern int responsibility_spawnattrs_setdisclaim(posix_spawnattr_t *attrs, int disclaim);

extern char **environ;

int main(int argc, char *argv[]) {
    if (argc < 2) {
        fprintf(stderr, "usage: figmod-launch <executable> [argument…]\n");
        return EX_USAGE;
    }
    posix_spawnattr_t attrs;
    posix_spawnattr_init(&attrs);
    // The spawn that replaces this process and starts none, as exec does.
    posix_spawnattr_setflags(&attrs, POSIX_SPAWN_SETEXEC);
    responsibility_spawnattrs_setdisclaim(&attrs, 1);
    // Returns only when the program could not be started.
    int error = posix_spawn(NULL, argv[1], NULL, &attrs, argv + 1, environ);
    fprintf(stderr, "figmod-launch: %s: %s\n", argv[1], strerror(error));
    return EX_OSERR;
}
