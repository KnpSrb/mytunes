package app.mytunes.mc;

import net.minecraft.ChatFormatting;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.network.chat.Component;

import java.util.List;

/** Плашка «Сейчас играет в MyTunes». Место, ширина и размер — из настроек; редактор — {@link HudEditScreen}. */
public final class Hud {
    static final int ACCENT = 0xFF1DB954; // зелёный MyTunes
    static final int PAD = 6;
    static final int ICON = 22;
    static final int MARGIN = 4;

    /** Прямоугольник плашки на экране (уже с масштабом). */
    record Box(int x, int y, int w, int h, float scale, int innerW, int innerH) {
        boolean contains(double mx, double my) { return mx >= x && mx <= x + w && my >= y && my <= y + h; }
    }

    static int innerHeight(boolean progress, boolean lyricLine) {
        int h = PAD + 9 + 3 + 9 + PAD;
        if (progress) h += 6;
        if (lyricLine) h += 12;
        return Math.max(h, PAD * 2 + ICON);
    }

    static Box layout(int screenW, int screenH, double fx, double fy, double scale, int width, boolean progress, boolean lyricLine) {
        int innerH = innerHeight(progress, lyricLine);
        int w = (int) Math.round(width * scale), h = (int) Math.round(innerH * scale);
        int x = MARGIN + (int) Math.round(fx * Math.max(0, screenW - w - MARGIN * 2));
        int y = MARGIN + (int) Math.round(fy * Math.max(0, screenH - h - MARGIN * 2));
        return new Box(x, y, w, h, (float) scale, width, innerH);
    }

    static Box layoutFromConfig(int screenW, int screenH) {
        return layout(screenW, screenH, Config.get(Config.HUD_X), Config.get(Config.HUD_Y), Config.get(Config.HUD_SCALE),
                Config.get(Config.HUD_WIDTH), Config.get(Config.HUD_PROGRESS), Config.get(Config.HUD_LYRIC_LINE));
    }

    /** Слой интерфейса (поверх хотбара). */
    static void renderLayer(GuiGraphics g, DeltaTracker delta) {
        Minecraft mc = Minecraft.getInstance();
        if (mc.options.hideGui || !Config.get(Config.HUD_ENABLED) || mc.player == null) return;
        NowPlaying.State st = NowPlaying.get();
        if (!st.hasTrack()) return;
        Box box = layoutFromConfig(g.guiWidth(), g.guiHeight());
        draw(g, box, st, Config.get(Config.HUD_PROGRESS), Config.get(Config.HUD_LYRIC_LINE));
    }

    /** Рисует плашку; в редакторе без связи с MyTunes — с подсказкой вместо трека. */
    static void draw(GuiGraphics g, Box box, NowPlaying.State st, boolean progress, boolean lyricLine) {
        Font font = Minecraft.getInstance().font;
        int W = box.innerW(), H = box.innerH();
        int alpha = (int) Math.round(Config.get(Config.HUD_OPACITY) * 2.55);
        g.pose().pushPose();
        g.pose().translate(box.x(), box.y(), 0);
        g.pose().scale(box.scale(), box.scale(), 1);

        g.fill(0, 0, W, H, alpha << 24 | 0x101010);
        g.fill(0, 0, 2, H, ACCENT); // полоска цвета MyTunes слева

        // «обложка»: зелёный квадрат с нотой; на паузе — знак паузы
        int ix = PAD + 2, iy = PAD;
        g.fill(ix, iy, ix + ICON, iy + ICON, ACCENT);
        String sym = st.hasTrack() && !st.playing() ? "⏸" : "♪";
        g.drawString(font, sym, ix + (ICON - font.width(sym)) / 2, iy + (ICON - 8) / 2, 0xFF0B0B0B, false);

        int tx = ix + ICON + 6, tw = W - tx - PAD;
        if (st.hasTrack()) {
            Component title = Component.literal(ellipsize(font, st.title().isEmpty() ? "—" : st.title(), tw, true)).withStyle(ChatFormatting.BOLD);
            g.drawString(font, title, tx, PAD + 1, 0xFFFFFFFF, true);
            String sub = st.artist() + (st.album().isEmpty() ? "" : " — " + st.album());
            g.drawString(font, ellipsize(font, sub, tw, false), tx, PAD + 13, 0xFFB3B3B3, false);
        } else {
            g.drawString(font, Component.translatable("mytunes.hud.offline").withStyle(ChatFormatting.BOLD), tx, PAD + 1, 0xFFFFFFFF, true);
            g.drawString(font, ellipsize(font, Component.translatable("mytunes.hud.offline_hint").getString(), tw, false), tx, PAD + 13, 0xFFB3B3B3, false);
        }

        int y = Math.max(PAD + 25, PAD + ICON + 3);
        if (progress) {
            double pos = st.hasTrack() ? st.position() : 0, dur = st.duration();
            String tL = time(pos), tR = dur > 0 ? time(dur) : "";
            int barX = PAD + 2 + font.width(tL) + 4, barW = W - barX - PAD - (tR.isEmpty() ? 0 : font.width(tR) + 4);
            g.drawString(font, tL, PAD + 2, y - 2, 0xFF8A8A8A, false);
            if (!tR.isEmpty()) g.drawString(font, tR, W - PAD - font.width(tR), y - 2, 0xFF8A8A8A, false);
            g.fill(barX, y + 1, barX + Math.max(0, barW), y + 3, 0x50FFFFFF);
            if (dur > 0) g.fill(barX, y + 1, barX + (int) Math.round(Math.max(0, barW) * Math.min(1, pos / dur)), y + 3, ACCENT);
            y += 10;
        }
        if (lyricLine) {
            String line = "";
            if (st.hasTrack()) {
                List<NowPlaying.Line> lines = st.timedLines();
                int i = NowPlaying.State.indexAt(lines, st.position());
                if (i >= 0) line = lines.get(i).text();
            }
            if (!line.isEmpty()) g.drawString(font, ellipsize(font, "♪ " + line, W - PAD * 2 - 2, false), PAD + 2, y, 0xFFDDFFE6, false);
        }
        g.pose().popPose();
    }

    static String time(double s) {
        int t = (int) Math.max(0, Math.floor(s));
        return t / 60 + ":" + String.format("%02d", t % 60);
    }

    /** Обрезает строку по ширине и ставит «…». */
    static String ellipsize(Font font, String s, int maxW, boolean bold) {
        if (width(font, s, bold) <= maxW) return s;
        int lo = 0, hi = s.length();
        while (lo < hi) { int m = (lo + hi + 1) >>> 1; if (width(font, s.substring(0, m) + "…", bold) <= maxW) lo = m; else hi = m - 1; }
        return s.substring(0, lo).stripTrailing() + "…";
    }

    private static int width(Font font, String s, boolean bold) {
        return bold ? font.width(Component.literal(s).withStyle(ChatFormatting.BOLD)) : font.width(s);
    }

    private Hud() {}
}
