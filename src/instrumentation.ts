export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { migrateDb } = await import("./server/db");
    const { assertOidcAdminAccess } = await import("./server/oidc");
    const { getConfig } = await import("./server/config");
    const { getDb } = await import("./server/db");
    const { loadOidcDiscovery, OidcDiscoveryError, setOidcDiscoveryState } = await import("./server/oidc-discovery");
    const { startWorker } = await import("./server/worker");
    try {
      await migrateDb(); // validates config and applies migrations at boot, retrying while Postgres starts
      const config = getConfig();
      if (config.oidc.enabled) {
        try {
          setOidcDiscoveryState({ status: "valid", metadata: await loadOidcDiscovery(config.oidc) });
        } catch (error) {
          const message = error instanceof OidcDiscoveryError ? error.message : "OIDC discovery validation failed.";
          const status = error instanceof OidcDiscoveryError ? error.kind : "invalid";
          setOidcDiscoveryState({ status, message });
          if (status === "unavailable") console.warn(`[auth] OIDC provider unavailable; native OIDC sign-in is disabled until Pulse restarts with a reachable provider. ${message}`);
          else console.error(`[auth] OIDC configuration is invalid; native OIDC sign-in is disabled. ${message}`);
          if (!config.oidc.allowPasswordLogin)
            throw new Error(`OIDC-only sign-in cannot start because ${message} Restore OIDC_ALLOW_PASSWORD_LOGIN=true and restart Pulse to recover access.`);
        }
      }
      await assertOidcAdminAccess(getDb(), config);
    } catch (err) {
      console.error(err);
      process.exit(1); // refuse to run (KTD13); Next would otherwise stay up serving 500s
    }
    startWorker();
  }
}
