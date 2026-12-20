package app.mytunes.mc;

import net.neoforged.neoforge.common.ModConfigSpec;

/** Настройки мода (config/mytunes-client.toml). Меняются в «Моды → MyTunes → Настроить» и в редакторе плашки. */
public final class Config {
    public static final ModConfigSpec SPEC;

    // плашка «Сейчас играет»
    public static final ModConfigSpec.BooleanValue HUD_ENABLED;
    public static final ModConfigSpec.DoubleValue HUD_X;      // 0 — у левого края, 1 — у правого
    public static final ModConfigSpec.DoubleValue HUD_Y;      // 0 — сверху, 1 — снизу
    public static final ModConfigSpec.DoubleValue HUD_SCALE;
    public static final ModConfigSpec.IntValue HUD_WIDTH;     // ширина без учёта масштаба, в пикселях интерфейса
    public static final ModConfigSpec.BooleanValue HUD_PROGRESS;
    public static final ModConfigSpec.BooleanValue HUD_LYRIC_LINE;
    public static final ModConfigSpec.IntValue HUD_OPACITY;   // фон, 0–100 %

    // строки текста в мире
    public static final ModConfigSpec.BooleanValue LYRICS_ENABLED;
    public static final ModConfigSpec.DoubleValue LYRICS_DISTANCE;
    public static final ModConfigSpec.DoubleValue LYRICS_HEIGHT;
    public static final ModConfigSpec.DoubleValue LYRICS_SCALE;
    public static final ModConfigSpec.BooleanValue LYRICS_THROUGH_WALLS;
    public static final ModConfigSpec.BooleanValue LYRICS_PLAIN;

    // связь с MyTunes
    public static final ModConfigSpec.IntValue PORT;

    static {
        ModConfigSpec.Builder b = new ModConfigSpec.Builder();
        b.push("hud");
        HUD_ENABLED = b.comment("Show the MyTunes now playing plate").define("hudEnabled", true);
        HUD_X = b.comment("Horizontal position: 0 = left edge, 1 = right edge").defineInRange("hudX", 0.0, 0.0, 1.0);
        HUD_Y = b.comment("Vertical position: 0 = top edge, 1 = bottom edge").defineInRange("hudY", 0.0, 0.0, 1.0);
        HUD_SCALE = b.comment("Plate size").defineInRange("hudScale", 1.0, 0.5, 3.0);
        HUD_WIDTH = b.comment("Plate width in GUI pixels (before scale)").defineInRange("hudWidth", 180, 110, 400);
        HUD_PROGRESS = b.comment("Show the progress bar and time").define("hudProgress", true);
        HUD_LYRIC_LINE = b.comment("Show the current lyric line on the plate").define("hudLyricLine", false);
        HUD_OPACITY = b.comment("Background opacity, percent").defineInRange("hudOpacity", 70, 0, 100);
        b.pop();

        b.push("lyrics");
        LYRICS_ENABLED = b.comment("Show lyric lines in the world around the player").define("lyricsEnabled", true);
        LYRICS_DISTANCE = b.comment("How far from the player lines appear, blocks").defineInRange("lyricsDistance", 4.0, 1.5, 12.0);
        LYRICS_HEIGHT = b.comment("Height above the eyes, blocks").defineInRange("lyricsHeight", 0.5, -1.5, 4.0);
        LYRICS_SCALE = b.comment("Text size").defineInRange("lyricsScale", 1.0, 0.3, 4.0);
        LYRICS_THROUGH_WALLS = b.comment("Lines are visible through blocks").define("lyricsThroughWalls", true);
        LYRICS_PLAIN = b.comment("Lyrics without timestamps: spread lines evenly over the track").define("lyricsPlain", true);
        b.pop();

        b.push("connection");
        PORT = b.comment("Local port of MyTunes (Settings -> For games: now playing). Only 127.0.0.1 is used")
                .defineInRange("port", 47811, 1024, 65535);
        b.pop();
        SPEC = b.build();
    }

    private Config() {}

    /** Значение до загрузки файла настроек — значение по умолчанию, без исключения. */
    static <T> T get(ModConfigSpec.ConfigValue<T> v) {
        try { return v.get(); } catch (IllegalStateException e) { return v.getDefault(); }
    }

    static void save() {
        try { SPEC.save(); } catch (Exception e) { MyTunesMod.LOG.warn("MyTunes: config not saved", e); }
    }
}
