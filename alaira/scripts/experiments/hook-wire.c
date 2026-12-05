/* Synthetic hook fixture only. The input is one short ASCII line, not JSON. */
#include <stdio.h>
#include <string.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static int atom(const char *value) {
    size_t n = strlen(value);
    if (n == 0 || n > 31) return 0;
    for (size_t i = 0; i < n; i++) {
        char c = value[i];
        if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-')) return 0;
    }
    return 1;
}

int main(void) {
#ifdef _WIN32
    /* Match sys.stdin.buffer: a CRLF frame must not become a valid LF frame. */
    if (_setmode(_fileno(stdin), _O_BINARY) == -1) {
        fputs("could-not-set-binary-stdin\n", stderr);
        return 1;
    }
#endif
    char line[65];
    size_t n = fread(line, 1, sizeof line, stdin);
    if (n < 4 || n >= sizeof line || line[n - 1] != '\n' || memchr(line, '\0', n) || ferror(stdin)) {
        puts("invalid");
        return 0;
    }
    line[n - 1] = '\0';
    char *sep = strchr(line, ' ');
    if (sep == NULL) {
        puts("invalid");
        return 0;
    }
    *sep++ = '\0';
    if (!atom(line) || !atom(sep)) {
        puts("invalid");
        return 0;
    }
    puts(strcmp(line, "read") == 0 && (strcmp(sep, "fixture-01") == 0 || strcmp(sep, "fixture-02") == 0)
        ? "allow" : "deny");
    return 0;
}
