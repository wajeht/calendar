import { ref, shallowRef, onBeforeUnmount } from "vue";

export function useAsyncData<Data>(
    fetcher: (options: { signal: AbortSignal }) => Promise<Data>,
    options: { immediate?: boolean } = {},
) {
    const { immediate = true } = options;

    const data = shallowRef<Data | null>(null);
    const error = shallowRef<unknown>(null);
    const loading = ref(false);
    let controller: AbortController | null = null;

    function abort() {
        if (controller) {
            controller.abort();
            controller = null;
        }
    }

    async function refresh(): Promise<Data | undefined> {
        abort();
        controller = new AbortController();
        loading.value = true;
        error.value = null;
        try {
            const result = await fetcher({ signal: controller.signal });
            data.value = result;
            return result;
        } catch (err) {
            if (err instanceof Error && err.name === "AbortError") return;
            error.value = err;
            throw err;
        } finally {
            loading.value = false;
        }
    }

    onBeforeUnmount(() => abort());

    if (immediate) {
        void refresh();
    }

    return { data, error, loading, refresh, abort };
}
