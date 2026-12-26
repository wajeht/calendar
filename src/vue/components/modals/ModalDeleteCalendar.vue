<script setup lang="ts">
import { api } from "../../api.js";
import { errorMessage } from "../../utils/errors.js";
import { ref } from "vue";
import { useToast } from "../../composables/useToast.js";
import type { Calendar } from "../../types.js";
import Modal from "../../components/Modal.vue";
import Button from "../../components/Button.vue";

const props = defineProps<{ calendar: Calendar; highZIndex?: boolean }>();

const emit = defineEmits<{ close: []; "calendar-deleted": [] }>();

const isLoading = ref(false);
const toast = useToast();

async function handleConfirm() {
    isLoading.value = true;
    try {
        const result = await api.calendar.delete(props.calendar.id);
        if (result.success) {
            toast.success(result.message || "Calendar deleted successfully");
            emit("calendar-deleted");
            emit("close");
        } else {
            toast.error(result.message || "Failed to delete calendar");
        }
    } catch (error) {
        toast.error("Error deleting calendar: " + errorMessage(error));
    } finally {
        isLoading.value = false;
    }
}

function handleClose() {
    emit("close");
}
</script>

<template>
    <Modal title="Delete Confirmation" :high-z-index="props.highZIndex" @close="handleClose">
        <p class="text-gray-700 dark:text-gray-300">
            Are you sure you want to delete "<strong>{{ props.calendar.name }}</strong
            >"? This action cannot be undone.
        </p>

        <template #footer>
            <div class="flex gap-2 justify-end">
                <Button variant="danger" @click="handleConfirm" :loading="isLoading">
                    Delete
                </Button>
                <Button @click="handleClose">Cancel</Button>
            </div>
        </template>
    </Modal>
</template>
