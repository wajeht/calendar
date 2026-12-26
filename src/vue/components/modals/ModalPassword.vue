<script setup lang="ts">
import { ref, reactive, nextTick, onMounted, useTemplateRef } from "vue";
import Modal from "../../components/Modal.vue";
import FormGroup from "../../components/FormGroup.vue";
import Input from "../../components/Input.vue";
import Button from "../../components/Button.vue";
import { api } from "../../api.js";
import { errorMessage, showFieldErrors } from "../../utils/errors.js";
import { useToast } from "../../composables/useToast.js";
import { useCap, type CapWidget } from "../../composables/useCap.js";

const emit = defineEmits<{ close: []; authenticated: [] }>();
const toast = useToast();
const isLoading = ref(false);

const password = ref("");
const passwordInput = useTemplateRef("passwordInput");
const capWidget = useTemplateRef<CapWidget>("capWidget");
const cap = useCap(capWidget);

const errors = reactive({
    password: "",
});

async function authenticate() {
    if (isLoading.value) return;

    errors.password = "";

    if (cap.enabled.value && !cap.token.value) {
        errors.password = "Please complete the captcha";
        return;
    }

    isLoading.value = true;
    try {
        const result = await api.auth.login(password.value, cap.token.value || undefined);
        if (result.success) {
            toast.success(result.message || "Logged in successfully");
            setTimeout(() => {
                emit("authenticated");
            }, 100);
        } else {
            toast.error(result.message || "Invalid password");
            showFieldErrors(errors, result.errors);
            isLoading.value = false;

            password.value = "";
            cap.reset();
            await nextTick();
            passwordInput.value?.focus();
            return;
        }
    } catch (error) {
        toast.error("Authentication error: " + errorMessage(error));
        isLoading.value = false;

        password.value = "";
        cap.reset();
        await nextTick();
        passwordInput.value?.focus();
        return;
    }
    isLoading.value = false;
}

onMounted(async () => {
    cap.load();
    await nextTick();
    passwordInput.value?.focus();
});
</script>

<template>
    <Modal title="Authentication Required" high-z-index @close="emit('close')">
        <form @submit.prevent="authenticate">
            <!-- Hidden username field for password managers -->
            <input
                type="text"
                name="username"
                autocomplete="username"
                value="admin"
                readonly
                aria-hidden="true"
                tabindex="-1"
                style="position: absolute; left: -9999px; width: 1px; height: 1px"
            />

            <FormGroup label="Password" required input-id="password" :error="errors.password">
                <Input
                    id="password"
                    v-model="password"
                    type="password"
                    placeholder="Enter password"
                    required
                    ref="passwordInput"
                    :disabled="isLoading"
                    autocomplete="current-password"
                    @keyup.enter="authenticate"
                />
            </FormGroup>

            <cap-widget
                v-if="cap.enabled.value"
                ref="capWidget"
                :data-cap-api-endpoint="cap.apiEndpoint.value"
                style="display: block; width: 100%; --cap-widget-width: 100%"
                @solve="cap.onSolve"
                @reset="cap.onReset"
                @error="cap.onReset"
            ></cap-widget>
        </form>

        <template #footer>
            <Button
                variant="primary"
                @click="authenticate"
                :loading="isLoading"
                :disabled="!password || (cap.enabled.value && !cap.token.value)"
            >
                Login
            </Button>
            <Button @click="emit('close')" :disabled="isLoading">Cancel</Button>
        </template>
    </Modal>
</template>
