# Native offside. The warning set is the CERT C build.
# Extra CFLAGS from the environment are appended (an -arch flag must not wipe these).
WARN := -std=c11 -O2 -Wall -Wextra -Wpedantic -Wformat=2 -Wformat-security \
	-Wnull-dereference -Wstrict-prototypes -Wshadow -Wundef \
	-fstack-protector-strong -D_FORTIFY_SOURCE=2
CFLAGS ?=
CPPFLAGS ?= -Isrc
LDFLAGS ?=

# MinGW's stack protector lives in libssp-0.dll. Link it in so the zip is one exe.
ifneq ($(findstring mingw,$(CC)),)
LDFLAGS += -static
endif

SRC := src/rt.c src/engine.c src/lang.c src/cpp.c src/objc.c src/rust.c src/lex.c src/host.c src/layout.c src/pascal.c src/spaced.c src/main.c
BUILD := build
OBJ := $(patsubst src/%.c,$(BUILD)/%.o,$(SRC))

.PHONY: all clean cite
all: $(BUILD)/offside

cite:
	$(MAKE) -C ../cite
	../cite/build/cite --self-test
	../cite/build/cite src

$(BUILD)/offside: $(OBJ)
	$(CC) $(WARN) $(CFLAGS) -o $@ $(OBJ) $(LDFLAGS)

$(BUILD)/%.o: src/%.c src/engine.h src/hooks.h src/rt.h
	mkdir -p $(BUILD)
	$(CC) $(CPPFLAGS) $(WARN) $(CFLAGS) -c -o $@ $<

clean:
	rm -rf $(BUILD)
