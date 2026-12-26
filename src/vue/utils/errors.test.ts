import { describe, expect, it } from "bun:test";
import { showFieldErrors } from "./errors.js";

describe("showFieldErrors", () => {
    it("shows only the errors of fields in the form", () => {
        const fields = { name: "", url: "" };
        showFieldErrors(fields, { url: "Invalid URL", general: "Not allowed" });
        expect(fields).toEqual({ name: "", url: "Invalid URL" });
    });

    it("accepts a failure without field errors", () => {
        const fields = { name: "" };
        showFieldErrors(fields, null);
        expect(fields).toEqual({ name: "" });
    });
});
