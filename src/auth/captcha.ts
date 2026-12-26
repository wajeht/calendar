import { z } from "zod";

import type { Configuration } from "../config.js";
import { ConfigurationError } from "../errors.js";

export interface Captcha {
    /** Only production checks tokens, and only with a site key and a secret. */
    enabled: boolean;
    apiEndpoint: string;
    verify(token: string): Promise<boolean>;
}

const outcomeSchema = z.object({ success: z.boolean().catch(false) });

export function createCaptcha({ app, cap }: Pick<Configuration, "app" | "cap">): Captcha {
    return {
        enabled: app.env === "production" && cap.siteKey !== "" && cap.secret !== "",
        apiEndpoint: `${cap.apiUrl}/${cap.siteKey}/`,

        async verify(token) {
            try {
                const response = await fetch(`${cap.apiUrl}/siteverify`, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ secret: cap.secret, response: token }),
                });
                return outcomeSchema.parse(await response.json()).success;
            } catch (error) {
                throw new ConfigurationError("Failed to verify Cap token", { cause: error });
            }
        },
    };
}
