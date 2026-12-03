/* MIT. Embed DSH's CPython so the plugin can load third-party wheels. */
#include <dlfcn.h>
#include <stdio.h>

int main(int argc, char **argv) {
    void *library = dlopen("@loader_path/../lib/libdsh-python3.12.dylib", RTLD_NOW | RTLD_GLOBAL);
    if (!library) {
        fprintf(stderr, "Cannot load DSH's CPython 3.12 library: %s\n", dlerror());
        return 1;
    }
    /* Py_BytesMain is part of CPython's Stable ABI and preserves ordinary CLI semantics. */
    int (*python_main)(int, char **) = dlsym(library, "Py_BytesMain");
    if (!python_main) {
        fprintf(stderr, "DSH's CPython library is missing Py_BytesMain: %s\n", dlerror());
        return 1;
    }
    return python_main(argc, argv);
}
