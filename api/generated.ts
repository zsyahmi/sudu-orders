// Generated from openapi.json by npm run contract. Do not edit.
export interface paths {
    "/api/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Bootstrap login or check session without extending it */
        get: operations["getSession"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Rotate session on sign-in or send authenticated deliberate activity */
        post: operations["login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Revoke current session */
        post: operations["logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read snapshot or check creation. Lookup requires key and both scope headers. Null means not seen yet. */
        get: operations["getOrders"];
        put?: never;
        /** Create once per key. First payload wins. Matching retries return current state. */
        post: operations["createOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/orders/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Change or undo against the reviewed version. Reuse mutationId only on retry. */
        patch: operations["changeStatus"];
        trace?: never;
    };
    "/api/demo/reset": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Replace demo orders only at the confirmed revision and generation */
        post: operations["resetWorkspace"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        Workspace: {
            id: number;
            revision: number;
            generation: number;
            timezone: string;
            businessDate: string;
        };
        Draft: {
            product: string;
            quantity: number;
            due: string;
        };
        Order: {
            product: string;
            quantity: number;
            due: string;
            id: number;
            /** @enum {string} */
            status: "Pending" | "In progress" | "Completed";
            version: number;
            lastMutationId: string | null;
        };
        Change: {
            /** @enum {string} */
            status: "Pending" | "In progress" | "Completed";
            version: number;
            mutationId: string;
        };
        Reset: {
            revision: number;
        };
        Identity: {
            accountId: number;
            name: string;
            idleExpiresAt: number;
            absoluteExpiresAt: number;
        };
        Login: {
            username: string;
            password: string;
        } | {
            /** @constant */
            activity: true;
        };
        Session: {
            identity: components["schemas"]["Identity"] | null;
            csrfToken: string;
            accounts: {
                username: string;
                password: string;
                name: string;
            }[];
        };
        Snapshot: {
            workspace: components["schemas"]["Workspace"];
            orders: components["schemas"]["Order"][];
        };
        Lookup: {
            workspace: components["schemas"]["Workspace"];
            order: components["schemas"]["Order"] | null;
        };
        Result: {
            workspace: components["schemas"]["Workspace"];
            order: components["schemas"]["Order"];
            replayed: boolean;
        };
        Problem: {
            type: string;
            title: string;
            status: number;
            detail: string;
            code: string;
            order?: components["schemas"]["Order"];
            fields?: {
                [key: string]: string;
            };
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getSession: {
        parameters: {
            query?: never;
            header?: {
                "X-API-Major"?: "1";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Session */
            200: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Session"];
                };
            };
            /** @description Rejected request or service failure. Use code for recovery. */
            default: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    login: {
        parameters: {
            query?: never;
            header: {
                "X-API-Major"?: "1";
                Origin: string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Login"];
            };
        };
        responses: {
            /** @description Session */
            200: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Session"];
                };
            };
            /** @description Rejected request or service failure. Use code for recovery. */
            default: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    logout: {
        parameters: {
            query?: never;
            header: {
                "X-API-Major"?: "1";
                Origin: string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No body */
            204: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Rejected request or service failure. Use code for recovery. */
            default: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getOrders: {
        parameters: {
            query?: {
                lookup?: "creation";
            };
            header?: {
                "X-API-Major"?: "1";
                /** @description If present, must match the current session. Prevents stale tabs from reading a switched account. */
                "X-CSRF-Token"?: string;
                "If-None-Match"?: string;
                "X-Workspace-Id"?: number;
                "X-Generation"?: number;
                "Idempotency-Key"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Read */
            200: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    ETag?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Snapshot"] | components["schemas"]["Lookup"];
                };
            };
            /** @description No body */
            304: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    ETag?: string;
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Rejected request or service failure. Use code for recovery. */
            default: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createOrder: {
        parameters: {
            query?: never;
            header: {
                "X-API-Major"?: "1";
                Origin: string;
                "X-CSRF-Token": string;
                "X-Workspace-Id": number;
                "X-Generation": number;
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Draft"];
            };
        };
        responses: {
            /** @description Result */
            200: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Result"];
                };
            };
            /** @description Result */
            201: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Result"];
                };
            };
            /** @description Rejected request or service failure. Use code for recovery. */
            default: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    changeStatus: {
        parameters: {
            query?: never;
            header: {
                "X-API-Major"?: "1";
                Origin: string;
                "X-CSRF-Token": string;
                "X-Workspace-Id": number;
                "X-Generation": number;
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Change"];
            };
        };
        responses: {
            /** @description Result */
            200: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Result"];
                };
            };
            /** @description Rejected request or service failure. Use code for recovery. */
            default: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    resetWorkspace: {
        parameters: {
            query?: never;
            header: {
                "X-API-Major"?: "1";
                Origin: string;
                "X-CSRF-Token": string;
                "X-Workspace-Id": number;
                "X-Generation": number;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Reset"];
            };
        };
        responses: {
            /** @description Snapshot */
            200: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Snapshot"];
                };
            };
            /** @description Rejected request or service failure. Use code for recovery. */
            default: {
                headers: {
                    "X-API-Version"?: "1.0.0";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
}
