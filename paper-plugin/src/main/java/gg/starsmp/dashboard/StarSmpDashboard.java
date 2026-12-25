package gg.starsmp.dashboard;

import com.google.gson.JsonObject;
import io.papermc.paper.event.player.PlayerAdvancementDoneEvent;
import org.bukkit.Bukkit;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.plugin.java.JavaPlugin;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public final class StarSmpDashboard extends JavaPlugin implements Listener {
    private HttpClient client;
    private ExecutorService executor;
    private String baseUrl;
    private String secret;
    private long startedAt;

    @Override public void onEnable() {
        saveDefaultConfig();
        baseUrl = getConfig().getString("dashboard-url", "").replaceAll("/+$", "");
        secret = getConfig().getString("ingest-secret", "");
        if (baseUrl.isBlank() || secret.isBlank() || secret.equals("CHANGE_ME")) {
            getLogger().severe("Configure dashboard-url and ingest-secret in plugins/StarSmpDashboard/config.yml");
            getServer().getPluginManager().disablePlugin(this);
            return;
        }
        startedAt = System.currentTimeMillis();
        executor = Executors.newSingleThreadExecutor(r -> { Thread t = new Thread(r, "star-dashboard-http"); t.setDaemon(true); return t; });
        client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        getServer().getPluginManager().registerEvents(this, this);
        long interval = Math.max(15, getConfig().getLong("status-interval-seconds", 30));
        getServer().getScheduler().runTaskTimer(this, this::sendStatus, 20L, interval * 20L);
        sendStatus();
        getLogger().info("STAR SMP Dashboard integration enabled.");
    }

    @Override public void onDisable() {
        if (executor != null) {
            executor.shutdown();
            try { if (!executor.awaitTermination(3, TimeUnit.SECONDS)) executor.shutdownNow(); }
            catch (InterruptedException e) { executor.shutdownNow(); Thread.currentThread().interrupt(); }
        }
    }

    @EventHandler public void onJoin(PlayerJoinEvent event) { sendEvent("join", event.getPlayer().getName(), "Player joined STAR SMP", null); }
    @EventHandler public void onQuit(PlayerQuitEvent event) { sendEvent("leave", event.getPlayer().getName(), "Player left STAR SMP", null); }
    @EventHandler public void onDeath(PlayerDeathEvent event) {
        String player = event.getEntity().getName();
        sendEvent("death", player, event.getDeathMessage() == null ? player + " died" : event.getDeathMessage(), "Death");
        if (event.getEntity().getKiller() != null) sendEvent("kill", event.getEntity().getKiller().getName(), "Eliminated " + player, "PvP kill");
    }
    @EventHandler public void onAdvancement(PlayerAdvancementDoneEvent event) {
        String key = event.getAdvancement().getKey().getKey();
        if (key.startsWith("recipes/")) return;
        sendEvent("advancement", event.getPlayer().getName(), key.replace('/', ' '), "Advancement earned");
    }

    private void sendStatus() {
        if (!Bukkit.isPrimaryThread()) { Bukkit.getScheduler().runTask(this, this::sendStatus); return; }
        JsonObject body = new JsonObject();
        body.addProperty("status", "online");
        body.addProperty("online", Bukkit.getOnlinePlayers().size());
        body.addProperty("maxPlayers", Math.max(1, Bukkit.getMaxPlayers()));
        body.addProperty("uptime", Math.max(0, (System.currentTimeMillis() - startedAt) / 1000));
        post("/api/ingest/status", body);
    }

    private void sendEvent(String type, String player, String description, String title) {
        JsonObject body = new JsonObject();
        body.addProperty("type", type); body.addProperty("player", player); body.addProperty("description", description);
        if (title != null) body.addProperty("title", title);
        post("/api/ingest/event", body);
    }

    private void post(String path, JsonObject body) {
        if (executor == null || executor.isShutdown()) return;
        executor.submit(() -> {
            try {
                HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + path))
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Bearer " + secret)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body.toString()))
                    .build();
                HttpResponse<Void> response = client.send(request, HttpResponse.BodyHandlers.discarding());
                if (response.statusCode() < 200 || response.statusCode() >= 300)
                    getLogger().warning("Dashboard API returned HTTP " + response.statusCode() + " for " + path);
            } catch (Exception e) { getLogger().warning("Could not reach dashboard API: " + e.getMessage()); }
        });
    }
}
