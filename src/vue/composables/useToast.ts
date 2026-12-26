import { ref } from "vue";

export type ToastType = "success" | "error" | "warning" | "info";

interface Toast {
    id: number;
    message: string;
    type: ToastType;
    title: string | null;
    visible: boolean;
}

const MAX_TOASTS = 5;
const toasts = ref<Toast[]>([]);
let toastId = 0;

export function useToast() {
    function addToast(
        message: string,
        type: ToastType = "info",
        title: string | null = null,
        duration = 5000,
    ): number | undefined {
        if (!message) return;

        const id = ++toastId;
        const toast: Toast = {
            id,
            message,
            type,
            title,
            visible: true,
        };

        toasts.value.push(toast);

        // Keep only the most recent toasts
        while (toasts.value.length > MAX_TOASTS) {
            toasts.value.shift();
        }

        if (duration > 0) {
            setTimeout(() => {
                removeToast(id);
            }, duration);
        }

        return id;
    }

    function removeToast(id: number | undefined) {
        const index = toasts.value.findIndex((t) => t.id === id);
        if (index > -1) {
            toasts.value.splice(index, 1);
        }
    }

    function success(message: string, title: string | null = null, duration = 5000) {
        return addToast(message, "success", title, duration);
    }

    function error(message: string, title: string | null = null, duration = 8000) {
        return addToast(message, "error", title, duration);
    }

    function warning(message: string, title: string | null = null, duration = 6000) {
        return addToast(message, "warning", title, duration);
    }

    function info(message: string, title: string | null = null, duration = 5000) {
        return addToast(message, "info", title, duration);
    }

    function clear() {
        toasts.value.splice(0);
    }

    return {
        toasts,
        addToast,
        removeToast,
        success,
        error,
        warning,
        info,
        clear,
    };
}
