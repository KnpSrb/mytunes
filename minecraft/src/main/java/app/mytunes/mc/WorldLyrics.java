package app.mytunes.mc;

import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.Camera;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.client.renderer.LightTexture;
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;
import net.minecraft.util.Mth;
import net.minecraft.world.phys.Vec3;
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;
import org.joml.Matrix4f;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

/**
 * Строки текста песни в мире. Когда начинается новая строка, она появляется на расстоянии нескольких блоков
 * вокруг игрока — каждая под своим углом от направления взгляда, — плавно проявляется с коротким «толчком» в такт,
 * а когда её сменяет следующая, бледнеет и уплывает вверх. Строки висят на месте: можно обойти их.
 */
public final class WorldLyrics {
    private static final float[] ANGLES = {0f, -38f, 30f, -16f, 42f, -30f, 14f};
    private static final double FADE_IN = 0.35, FADE_OUT = 1.4, PULSE = 0.25;
    private static final int MAX_WIDTH = 220;

    private record Floater(String text, Vec3 pos, long born, int slot, long[] died) {
        boolean dead(long now) { return died[0] != 0 && (now - died[0]) / 1e9 > FADE_OUT; }
    }

    private static final List<Floater> floaters = new ArrayList<>();
    private static String trackId = null;
    private static int lastIdx = -1;
    private static double lastPos = 0;
    private static int spawned = 0;

    /** Вызывается каждый кадр (после полупрозрачных блоков). */
    static void render(RenderLevelStageEvent event) {
        if (event.getStage() != RenderLevelStageEvent.Stage.AFTER_TRANSLUCENT_BLOCKS) return;
        Minecraft mc = Minecraft.getInstance();
        LocalPlayer player = mc.player;
        if (player == null || mc.level == null) return;
        long now = System.nanoTime();
        update(player, now);
        if (floaters.isEmpty() || mc.options.hideGui) return;

        Camera cam = event.getCamera();
        Vec3 c = cam.getPosition();
        PoseStack ps = event.getPoseStack();
        MultiBufferSource.BufferSource buf = mc.renderBuffers().bufferSource();
        Font font = mc.font;
        boolean through = Config.get(Config.LYRICS_THROUGH_WALLS);
        float base = 0.028f * Config.get(Config.LYRICS_SCALE).floatValue();

        for (Floater f : floaters) {
            double age = (now - f.born()) / 1e9;
            double gone = f.died()[0] == 0 ? 0 : (now - f.died()[0]) / 1e9;
            float a = (float) (smooth(age / FADE_IN) * (1 - smooth(gone / FADE_OUT)));
            if (a < 0.03f) continue;
            float pulse = (float) (1 + 0.18 * Math.max(0, 1 - age / PULSE));
            float s = base * pulse * (f.died()[0] == 0 ? 1f : 0.85f);
            double rise = gone * 0.45;

            ps.pushPose();
            ps.translate(f.pos().x - c.x, f.pos().y + rise - c.y, f.pos().z - c.z);
            ps.mulPose(cam.rotation()); // всегда лицом к игроку, как табличка с именем
            ps.scale(s, -s, s);
            Matrix4f m = ps.last().pose();
            List<FormattedCharSequence> lines = font.split(Component.literal(f.text()), MAX_WIDTH);
            int rgb = f.died()[0] == 0 ? 0xFFFFFF : 0xB8C4BD;
            int color = Math.max(5, (int) (a * 255)) << 24 | rgb;
            int bg = (int) (a * 0.35f * 255) << 24;
            float y0 = -lines.size() * 10 / 2f;
            for (int i = 0; i < lines.size(); i++) {
                FormattedCharSequence line = lines.get(i);
                float x = -font.width(line) / 2f;
                font.drawInBatch(line, x, y0 + i * 10, color, false, m, buf,
                        through ? Font.DisplayMode.SEE_THROUGH : Font.DisplayMode.NORMAL, bg, LightTexture.FULL_BRIGHT);
                if (through) // сквозь блоки — бледнее; поверх — обычная яркость там, где строку ничто не закрывает
                    font.drawInBatch(line, x, y0 + i * 10, color, false, m, buf, Font.DisplayMode.NORMAL, 0, LightTexture.FULL_BRIGHT);
            }
            ps.popPose();
        }
        buf.endBatch();
    }

    /** Следит за текущей строкой и создаёт/гасит строки в мире. */
    private static void update(LocalPlayer player, long now) {
        floaters.removeIf(f -> f.dead(now));
        NowPlaying.State st = NowPlaying.get();
        if (!Config.get(Config.LYRICS_ENABLED) || !st.hasTrack()) { fadeAll(now); trackId = null; lastIdx = -1; return; }
        if (!st.id().equals(trackId)) { fadeAll(now); trackId = st.id(); lastIdx = -1; }

        List<NowPlaying.Line> lines = st.timedLines();
        double pos = st.position();
        if (pos + 1.5 < lastPos) { fadeAll(now); lastIdx = -1; } // перемотка назад
        lastPos = pos;
        int idx = NowPlaying.State.indexAt(lines, pos);
        if (idx == lastIdx) return;
        lastIdx = idx;
        fadeAll(now);
        if (idx < 0) return;
        String text = lines.get(idx).text().strip();
        if (text.isEmpty()) return; // проигрыш — просто гасим прошлую строку
        floaters.add(new Floater(text, place(player, spawned), now, spawned, new long[]{0}));
        spawned++;
        if (floaters.size() > 8) floaters.remove(0);
    }

    /** Точка перед игроком под углом от направления взгляда: строки идут то слева, то справа, то по центру. */
    private static Vec3 place(LocalPlayer p, int n) {
        double d = Config.get(Config.LYRICS_DISTANCE), h = Config.get(Config.LYRICS_HEIGHT);
        float yaw = p.getYRot() + ANGLES[n % ANGLES.length];
        double r = Math.toRadians(yaw);
        Vec3 eye = p.getEyePosition();
        double up = h + (n % 2 == 0 ? 0 : 0.35) + (n % 3 == 2 ? -0.2 : 0);
        return new Vec3(eye.x - Math.sin(r) * d, eye.y + up, eye.z + Math.cos(r) * d);
    }

    private static void fadeAll(long now) {
        for (Iterator<Floater> it = floaters.iterator(); it.hasNext(); ) {
            Floater f = it.next();
            if (f.died()[0] == 0) f.died()[0] = now;
        }
    }

    private static double smooth(double t) {
        t = Mth.clamp(t, 0, 1);
        return t * t * (3 - 2 * t);
    }

    private WorldLyrics() {}
}
