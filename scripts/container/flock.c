// The container only needs the descriptor form used by scripts/backup.ts.
// Fail closed for any other invocation. The parent holds the open file
// description, so exiting this process does not release the acquired lock.
#include <errno.h>
#include <string.h>
#include <sys/file.h>

int main(int argc, char **argv) {
    if (argc != 3 || strcmp(argv[1], "-n") || strcmp(argv[2], "3")) return 2;
    if (flock(3, LOCK_EX | LOCK_NB) == 0) return 0;
    return errno == EWOULDBLOCK ? 1 : 2;
}
