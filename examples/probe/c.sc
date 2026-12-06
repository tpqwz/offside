#include <stdio.h>

#define DOUBLE(x) ((x) + (x))

struct Point:
    int x
    int y

union Num:
    int i
    float f

enum Color:
    RED,
    GREEN = 2,
    BLUE

int add(int a, int b):
    return a + b

int sign(int n):
    if (n < 0):
        return -1
    else if (n > 0):
        return 1
    else:
        return 0

int apply(int (*fp)(int, int), int a, int b):
    return fp(a, b)

struct Info:
    struct Item:
        int column
    *items
    struct Flag:
        int bit
    fg

struct __attribute__((packed)) Pair:
    char tag
    int value

static int trace = 0

static void sink(const char *fmt, int v):
    (void)fmt
    (void)v

#define MARK(A) if (trace) sink A

int marked(int v):
    int rc = 0
    MARK(("x %d\n", v))
    if (v):
        rc = 1
    else:
        rc = 2
    return rc

int drain(int rc):
    do:
        rc--
    while (rc > 0 &&
           rc > -3)
    return rc

int main(void):
    struct Point p = {1, 2}
    int n = add(p.x, p.y)
    if (n > 0):
        printf("pos %d\n", n)
    else:
        printf("zero\n")
    for (int i = 0; i < n && i < 3; i++):
        printf("i %d\n", i)
    int k = 0
    do:
        k++
    while (k < 2)
    switch (n):
        case 1:
            {
                n = DOUBLE(1)
            } /* FALLTHROUGH */
        case 2:
            puts("two")
            break
        default:
            puts("other")
            break
    int flag = n > 1 ? 1 : 0
    int xs[] = {1, 2, 3,}
    struct Info info
    struct Item item = { 4 }
    info.items = &item
    info.fg.bit = 1
    if (sign(-1) != -1 || apply(add, 1, 2) != 3) return 1
    struct Point q = {.x = 4, .y = 5}
    struct Pair bits = {'z', 1}
    if (drain(2) != 0 || info.items->column != 4 || info.fg.bit != 1) return 1
    if (q.x != 4 || bits.value != 1 || marked(0) != 2) return 1
    if (flag == 0 || xs[0] != 1) goto error
    #if 0
    return 2
    #else
    puts("ok")
    return 0
    #endif
    error:
        return 1
