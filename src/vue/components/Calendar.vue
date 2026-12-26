<script setup lang="ts">
import {
    ref,
    shallowRef,
    onMounted,
    onUnmounted,
    reactive,
    useTemplateRef,
    defineAsyncComponent,
} from "vue";
import type { CalendarOptions, EventApi, EventClickArg } from "@fullcalendar/core";
import FullCalendar from "@fullcalendar/vue3";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import iCalendarPlugin from "@fullcalendar/icalendar";

// Vue does not recognize the modules of the development server, so this unwraps them.
const PasswordModal = defineAsyncComponent(
    async () => (await import("./modals/ModalPassword.vue")).default,
);
const SettingsModal = defineAsyncComponent(
    async () => (await import("./modals/ModalSettings.vue")).default,
);
const EventModal = defineAsyncComponent(
    async () => (await import("./modals/ModalEvent.vue")).default,
);
const ConfirmModal = defineAsyncComponent(
    async () => (await import("./modals/ModalConfirm.vue")).default,
);
const SetupPasswordModal = defineAsyncComponent(
    async () => (await import("./modals/ModalSetupPassword.vue")).default,
);

import { useToast } from "../composables/useToast.js";
import { useAuthStore } from "../composables/useAuthStore.js";
import { useTheme } from "../composables/useTheme.js";
import { useLogger } from "../composables/useLogger.js";
import type { Calendar, CalendarEvent, CalendarSource, DisplayedEvent } from "../types.js";
import { formatLocalDate } from "../utils/date.js";

/** Finds an event again after signing in, when the server sends the details. */
interface EventIdentity {
    calendarId: string | null;
    uid: string;
    start: number | null;
    end: number | null;
    allDay: boolean;
}

interface ConfirmDialog {
    show: boolean;
    title: string;
    message: string;
    type: string;
    confirmText: string;
    resolve: (() => void) | null;
    reject: (() => void) | null;
}

const toast = useToast();
const logger = useLogger("Calendar");
const auth = useAuthStore();
const { initialize: initTheme } = useTheme();
const calendars = ref<Calendar[]>([]);

const calendarRef = useTemplateRef("calendarRef");
const eventSources = ref<CalendarSource[]>([]);

const showPasswordModal = ref(false);
const showSettingsModal = ref(false);
const showEventModal = ref(false);
const showSetupPasswordModal = ref(false);
const selectedEvent = shallowRef<DisplayedEvent | null>(null);
const selectedEventCalendar = ref<CalendarSource | null>(null);
const pendingPrivateEvent = ref<EventIdentity | null>(null);
const settingsInitialTab = ref("calendars");

const confirmDialog = reactive<ConfirmDialog>({
    show: false,
    title: "",
    message: "",
    type: "default",
    confirmText: "Confirm",
    resolve: null,
    reject: () => {
        confirmDialog.show = false;
        confirmDialog.resolve = null;
        confirmDialog.reject = null;
    },
});

const viewMappings: Record<string, string> = {
    month: "dayGridMonth",
    week: "timeGridWeek",
    day: "timeGridDay",
    list: "listMonth",
};

function getInitialView() {
    const params = new URLSearchParams(window.location.search);
    return viewMappings[params.get("view") ?? ""] || "timeGridWeek";
}

function getInitialDate() {
    const params = new URLSearchParams(window.location.search);
    return params.get("date") || undefined;
}

const calendarOptions = ref<CalendarOptions>({
    plugins: [dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin, iCalendarPlugin],
    initialView: getInitialView(),
    initialDate: getInitialDate(),
    firstDay: 1,
    headerToolbar: {
        left: "prev,next today",
        center: "title",
        right: "dayGridMonth,timeGridWeek,timeGridDay,listMonth settingsButton",
    },
    customButtons: {
        settingsButton: {
            text: "settings",
            hint: "Manage Calendars",
            click: handleSettingsClick,
        },
    },
    height: "100%",
    nowIndicator: true,
    expandRows: true,
    editable: false,
    selectable: false,
    selectMirror: false,
    businessHours: {
        daysOfWeek: [1, 2, 3, 4, 5],
        startTime: "09:00",
        endTime: "17:00",
    },
    eventSources: [],
    eventClick: handleEventClick,
    eventSourceFailure: handleEventSourceFailure,
    eventClassNames: getEventClassNames,
    datesSet: updateURL,
});

function getEventClassNames(arg: { event: EventApi }) {
    const end = arg.event.end ?? arg.event.start;
    return end && end < new Date() ? ["fc-event-past"] : [];
}

async function handleSettingsClick() {
    if (auth.isPasswordConfigured.value === false) {
        showSetupPasswordModal.value = true;
    } else {
        settingsInitialTab.value = auth.isAuthenticated.value ? "calendars" : "about";
        showSettingsModal.value = true;
    }
}

function handleShowPasswordModal() {
    showAuthenticationModal();
}

function showAuthenticationModal() {
    if (auth.isPasswordConfigured.value === false) {
        showSetupPasswordModal.value = true;
        return;
    }

    showPasswordModal.value = true;
}

function closePasswordModal() {
    showPasswordModal.value = false;
    pendingPrivateEvent.value = null;
}

function closeSetupPasswordModal() {
    showSetupPasswordModal.value = false;
    pendingPrivateEvent.value = null;
}

function handlePasswordConfigured() {
    showSetupPasswordModal.value = false;
    auth.setPasswordConfigured(true);
    showPasswordModal.value = true;
}

function getEventIdentity(event: EventApi): EventIdentity {
    return {
        calendarId: event.source?.id ?? null,
        uid: event.extendedProps?.uid || "",
        start: event.start ? new Date(event.start).getTime() : null,
        end: event.end ? new Date(event.end).getTime() : null,
        allDay: Boolean(event.allDay),
    };
}

function isSameEvent(event: CalendarEvent, identity: EventIdentity): boolean {
    if (event.extendedProps?.uid && identity.uid && event.extendedProps.uid !== identity.uid) {
        return false;
    }

    const start = event.start ? new Date(event.start).getTime() : null;
    const end = event.end ? new Date(event.end).getTime() : null;

    return (
        start === identity.start &&
        end === identity.end &&
        Boolean(event.allDay) === identity.allDay
    );
}

function showEvent(event: DisplayedEvent, sourceCalendar: CalendarSource | null) {
    selectedEvent.value = event;
    selectedEventCalendar.value = sourceCalendar;
    showEventModal.value = true;
}

function handleEventClick(info: EventClickArg) {
    info.jsEvent.preventDefault();

    if (
        !auth.isAuthenticated.value &&
        info.event.extendedProps &&
        !info.event.extendedProps.show_details_to_public
    ) {
        pendingPrivateEvent.value = getEventIdentity(info.event);
        showAuthenticationModal();
        return;
    }

    const sourceCalendar = eventSources.value.find(
        ({ id }) => String(id) === info.event.source?.id,
    );
    showEvent(info.event, sourceCalendar ?? null);
}

function closeEventModal() {
    showEventModal.value = false;
    selectedEvent.value = null;
    selectedEventCalendar.value = null;
}

function handleEventSourceFailure(error: unknown) {
    console.error("Calendar load failed:", error);
    toast.error("Failed to load calendar events");
}

function showPendingPrivateEvent(calendarData: Calendar[]) {
    const pending = pendingPrivateEvent.value;
    pendingPrivateEvent.value = null;
    if (!pending) return;

    const sourceCalendar = calendarData.find((cal) => String(cal.id) === pending.calendarId);
    const event = sourceCalendar?.events?.find((event) => isSameEvent(event, pending));
    if (!sourceCalendar || !event) return;

    showEvent(event, sourceCalendar);
}

async function handleAuthenticated() {
    showPasswordModal.value = false;
    showSettingsModal.value = false;
    const { calendars: data } = await auth.refresh();
    calendars.value = data;
    updateCalendarSources(data);
    showPendingPrivateEvent(data);
    settingsInitialTab.value = "calendars";
}

function updateCalendarSources(calendarData: Calendar[]) {
    const calendar = calendarRef.value?.getApi();
    if (!calendar) return;

    calendar.removeAllEventSources();
    eventSources.value = [];

    for (const cal of calendarData) {
        if (!cal?.id) continue;

        calendar.addEventSource({
            id: String(cal.id),
            events: cal.events || [],
            color: cal.color,
        });

        eventSources.value.push({
            id: cal.id,
            name: cal.name,
            color: cal.color,
        });
    }

    calendar.render();
}

async function reloadCalendars() {
    try {
        const { calendars: data } = await auth.refresh();
        calendars.value = data;
        updateCalendarSources(data);
    } catch {
        toast.error("Failed to load calendars");
    }
}

function updateURL() {
    const calendar = calendarRef.value?.getApi();
    if (!calendar) return;

    const view = calendar.view;
    const date = calendar.getDate();
    const today = formatLocalDate(new Date());
    const currentDate = formatLocalDate(date);

    const viewName =
        Object.keys(viewMappings).find((key) => viewMappings[key] === view.type) || "week";

    const url = new URL(window.location.href);
    url.searchParams.set("view", viewName);

    if (currentDate !== today) {
        url.searchParams.set("date", currentDate);
    } else {
        url.searchParams.delete("date");
    }

    window.history.replaceState({}, "", url.toString());
}

const lastKnownDate = ref(formatLocalDate(new Date()));
const midnightTimeout = ref<ReturnType<typeof setTimeout> | null>(null);

function navigateToTodayIfNeeded(previousDate: string) {
    const calendar = calendarRef.value?.getApi();
    if (!calendar) return;

    // Only auto-navigate if no modals are open
    const isIdle =
        !showPasswordModal.value &&
        !showSettingsModal.value &&
        !showEventModal.value &&
        !showSetupPasswordModal.value &&
        !confirmDialog.show;

    if (isIdle) {
        const calendarDate = formatLocalDate(calendar.getDate());

        // If calendar was showing the previous date, navigate to new today
        if (calendarDate === previousDate) {
            calendar.today();
            updateURL();
        }
    }
}

function handleDateChange() {
    const currentDate = formatLocalDate(new Date());
    if (currentDate === lastKnownDate.value) return;

    const previousDate = lastKnownDate.value;
    lastKnownDate.value = currentDate;

    navigateToTodayIfNeeded(previousDate);
    scheduleMidnightUpdate();
}

function handleVisibilityChange() {
    if (document.visibilityState === "visible") {
        handleDateChange();
    }
}

function scheduleMidnightUpdate() {
    if (midnightTimeout.value) clearTimeout(midnightTimeout.value);

    const now = new Date();
    const midnight = new Date(now);
    midnight.setDate(midnight.getDate() + 1);
    midnight.setHours(0, 0, 0, 100); // 100ms after midnight

    const msUntilMidnight = midnight.getTime() - now.getTime();
    midnightTimeout.value = setTimeout(handleDateChange, msUntilMidnight);
}

onMounted(async () => {
    logger.log("Mount started");
    initTheme();

    const { calendars: data, fromCache, sync } = await auth.initialize();
    logger.log("Initialize done, fromCache:", fromCache, "calendars:", data.length);
    calendars.value = data;
    updateCalendarSources(data);

    if (fromCache && sync) {
        const syncToastId = toast.info("Syncing...", null, 0);
        try {
            const freshData = await sync();
            calendars.value = freshData;
            updateCalendarSources(freshData);
        } finally {
            toast.removeToast(syncToastId);
        }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    scheduleMidnightUpdate();
    logger.log("Mount complete");
});

onUnmounted(() => {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    if (midnightTimeout.value) {
        clearTimeout(midnightTimeout.value);
        midnightTimeout.value = null;
    }
});
</script>

<template>
    <main class="h-screen w-screen">
        <FullCalendar ref="calendarRef" :options="calendarOptions" />

        <PasswordModal
            v-if="showPasswordModal"
            @close="closePasswordModal"
            @authenticated="handleAuthenticated"
        />

        <SettingsModal
            v-if="showSettingsModal"
            @close="showSettingsModal = false"
            :calendars="calendars"
            :initial-tab="settingsInitialTab"
            :is-authenticated="auth.isAuthenticated.value"
            @calendar-updated="reloadCalendars"
            @show-password-modal="handleShowPasswordModal"
            @auth-changed="reloadCalendars"
        />

        <EventModal
            v-if="showEventModal"
            :event="selectedEvent"
            :calendar="selectedEventCalendar"
            @close="closeEventModal"
        />

        <ConfirmModal
            v-if="confirmDialog.show"
            :title="confirmDialog.title"
            :message="confirmDialog.message"
            :type="confirmDialog.type"
            :confirm-text="confirmDialog.confirmText"
            @confirm="confirmDialog.resolve?.()"
            @cancel="confirmDialog.reject?.()"
        />

        <SetupPasswordModal
            v-if="showSetupPasswordModal"
            @close="closeSetupPasswordModal"
            @password-configured="handlePasswordConfigured"
        />
    </main>
</template>

<style>
.fc .fc-toolbar.fc-header-toolbar {
    padding-left: 10px;
    padding-top: 10px;
    padding-right: 10px;
}

.fc .fc-event-past {
    opacity: 0.45;
}
</style>
