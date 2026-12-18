package app.mytunes.mc;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Что играет в MyTunes. Приложение MyTunes для компьютера отдаёт это на http://127.0.0.1:47811
 * (Настройки → «Для игр: что сейчас играет»): /now-playing — трек и позиция, /lyrics — строки текста с временем.
 * Опрос в отдельном потоке раз в 0,5 с; между ответами позиция считается по часам, чтобы строки менялись плавно.
 * Ничего не отправляется в интернет и на сервер Minecraft.
 */
public final class NowPlaying {
    public record Line(double time, String text) {}

    public record Lyrics(String key, boolean synced, List<Line> lines) {
        static final Lyrics NONE = new Lyrics("", false, List.of());
    }

    /** Снимок состояния; меняется целиком, читать можно из любого потока. */
    public record State(boolean connected, boolean playing, String id, String title, String artist, String album,
                        double duration, double pos, double rate, long at, Lyrics lyrics) {
        static final State OFFLINE = new State(false, false, null, "", "", "", 0, 0, 1, System.nanoTime(), Lyrics.NONE);

        public boolean hasTrack() { return connected && id != null; }

        /** Позиция сейчас (секунды): ответ MyTunes + прошедшее время, если играет. */
        public double position() {
            if (!playing) return pos;
            double p = pos + (System.nanoTime() - at) / 1e9 * rate;
            return duration > 0 ? Math.min(p, duration) : p;
        }

        /**
         * Время строк. Текст без меток времени (synced = false) — строки равномерно по длине трека,
         * если это разрешено в настройках; иначе пусто.
         */
        public List<Line> timedLines() {
            if (lyrics.synced()) return lyrics.lines();
            if (!Config.get(Config.LYRICS_PLAIN) || duration <= 0) return List.of();
            List<Line> src = new ArrayList<>();
            for (Line l : lyrics.lines()) if (!l.text().isBlank()) src.add(l);
            if (src.isEmpty()) return List.of();
            List<Line> out = new ArrayList<>(src.size());
            double step = duration / (src.size() + 1);
            for (int i = 0; i < src.size(); i++) out.add(new Line(step * (i + 0.5), src.get(i).text()));
            return out;
        }

        /** Номер текущей строки или -1 (ещё не началась / текста нет). */
        public static int indexAt(List<Line> lines, double t) {
            int lo = 0, hi = lines.size() - 1, ans = -1;
            while (lo <= hi) { int m = (lo + hi) >>> 1; if (lines.get(m).time() <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
            return ans;
        }
    }

    private static volatile State state = State.OFFLINE;
    private static Thread thread;

    public static State get() { return state; }

    static synchronized void start() {
        if (thread != null) return;
        thread = new Thread(NowPlaying::loop, "MyTunes now playing");
        thread.setDaemon(true);
        thread.start();
    }

    private static void loop() {
        HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofMillis(400)).version(HttpClient.Version.HTTP_1_1).build();
        int fails = 0;
        while (true) {
            try {
                poll(http);
                fails = 0;
                Thread.sleep(500);
            } catch (InterruptedException e) {
                return;
            } catch (Exception e) {
                // MyTunes не запущен или переключатель выключен — плашка прячется, пробуем реже
                if (state.connected()) MyTunesMod.LOG.info("MyTunes: no connection ({})", e.toString());
                state = State.OFFLINE;
                try { Thread.sleep(Math.min(5000, 1000 + 500L * fails++)); } catch (InterruptedException ie) { return; }
            }
        }
    }

    private static String fetch(HttpClient http, String path) throws Exception {
        int port = Config.get(Config.PORT);
        HttpRequest req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .timeout(Duration.ofMillis(1500)).header("Accept", "application/json").GET().build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (res.statusCode() != 200) throw new IllegalStateException("HTTP " + res.statusCode());
        return res.body();
    }

    private static void poll(HttpClient http) throws Exception {
        long sent = System.nanoTime();
        JsonObject o = JsonParser.parseString(fetch(http, "/now-playing")).getAsJsonObject();
        long at = (sent + System.nanoTime()) / 2; // позиция посчитана примерно посередине запроса
        State prev = state;
        JsonObject tr = o.has("track") && o.get("track").isJsonObject() ? o.getAsJsonObject("track") : null;
        if (tr == null) { state = new State(true, false, null, "", "", "", 0, 0, 1, at, Lyrics.NONE); return; }

        Lyrics lyr = Lyrics.NONE;
        JsonObject li = o.has("lyrics") && o.get("lyrics").isJsonObject() ? o.getAsJsonObject("lyrics") : null;
        if (li != null) {
            String key = str(li, "key");
            lyr = key.equals(prev.lyrics().key()) && !key.isEmpty() ? prev.lyrics() : loadLyrics(http, key);
        }
        state = new State(true, "playing".equals(str(o, "state")), str(tr, "id"), str(tr, "title"), str(tr, "artist"), str(tr, "album"),
                num(tr, "duration"), num(o, "pos"), o.has("rate") ? num(o, "rate") : 1, at, lyr);
    }

    private static Lyrics loadLyrics(HttpClient http, String key) throws Exception {
        JsonObject o = JsonParser.parseString(fetch(http, "/lyrics")).getAsJsonObject();
        List<Line> lines = new ArrayList<>();
        JsonArray arr = o.has("lines") && o.get("lines").isJsonArray() ? o.getAsJsonArray("lines") : new JsonArray();
        for (JsonElement e : arr) {
            if (!e.isJsonObject()) continue;
            JsonObject l = e.getAsJsonObject();
            JsonElement t = l.get("t");
            lines.add(new Line(t == null || t.isJsonNull() ? -1 : t.getAsDouble(), str(l, "text")));
        }
        boolean synced = o.has("synced") && o.get("synced").getAsBoolean();
        return new Lyrics(str(o, "key").isEmpty() ? key : str(o, "key"), synced, Collections.unmodifiableList(lines));
    }

    private static String str(JsonObject o, String k) {
        JsonElement e = o.get(k);
        return e == null || e.isJsonNull() ? "" : e.getAsString();
    }

    private static double num(JsonObject o, String k) {
        JsonElement e = o.get(k);
        try { return e == null || e.isJsonNull() ? 0 : e.getAsDouble(); } catch (Exception ex) { return 0; }
    }

    private NowPlaying() {}
}
