package app.mytunes.mc;

import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import net.minecraft.util.Mth;

/**
 * Редактор плашки: тянуть мышью — место, колёсико — размер, Shift + колёсико — ширина.
 * Сохраняется при закрытии (Esc или «Готово») в config/mytunes-client.toml.
 */
public class HudEditScreen extends Screen {
    private final Screen parent;
    private double fx, fy, scale;
    private int plateW;
    private boolean enabled;
    private boolean dragging;
    private double grabX, grabY;
    private Button toggle;

    public HudEditScreen(Screen parent) {
        super(Component.translatable("mytunes.editor.title"));
        this.parent = parent;
        fx = Config.get(Config.HUD_X);
        fy = Config.get(Config.HUD_Y);
        scale = Config.get(Config.HUD_SCALE);
        plateW = Config.get(Config.HUD_WIDTH);
        enabled = Config.get(Config.HUD_ENABLED);
    }

    private Hud.Box box() {
        return Hud.layout(this.width, this.height, fx, fy, scale, plateW, Config.get(Config.HUD_PROGRESS), Config.get(Config.HUD_LYRIC_LINE));
    }

    @Override
    protected void init() {
        int cx = this.width / 2, y = this.height / 2 + 20;
        toggle = addRenderableWidget(Button.builder(toggleLabel(), b -> { enabled = !enabled; b.setMessage(toggleLabel()); })
                .bounds(cx - 154, y, 100, 20).build());
        addRenderableWidget(Button.builder(Component.translatable("mytunes.editor.reset"), b -> { fx = 0; fy = 0; scale = 1.0; plateW = 180; })
                .bounds(cx - 50, y, 100, 20).build());
        addRenderableWidget(Button.builder(Component.translatable("gui.done"), b -> onClose()).bounds(cx + 54, y, 100, 20).build());
    }

    private Component toggleLabel() {
        return Component.translatable(enabled ? "mytunes.editor.shown" : "mytunes.editor.hidden");
    }

    @Override
    public void render(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
        super.render(g, mouseX, mouseY, partialTick);
        int cx = this.width / 2;
        g.drawCenteredString(this.font, this.title, cx, this.height / 2 - 30, 0xFFFFFFFF);
        g.drawCenteredString(this.font, Component.translatable("mytunes.editor.hint"), cx, this.height / 2 - 16, 0xFFB3B3B3);
        g.drawCenteredString(this.font, Component.translatable("mytunes.editor.size", Math.round(scale * 100), plateW), cx, this.height / 2 - 2, 0xFF8A8A8A);

        Hud.Box b = box();
        Hud.draw(g, b, NowPlaying.get(), Config.get(Config.HUD_PROGRESS), Config.get(Config.HUD_LYRIC_LINE));
        int c = dragging || b.contains(mouseX, mouseY) ? Hud.ACCENT : 0xAAFFFFFF;
        g.renderOutline(b.x() - 1, b.y() - 1, b.w() + 2, b.h() + 2, c);
        if (!enabled) g.fill(b.x(), b.y(), b.x() + b.w(), b.y() + b.h(), 0x99000000);
    }

    @Override
    public boolean mouseClicked(double mx, double my, int button) {
        if (super.mouseClicked(mx, my, button)) return true;
        Hud.Box b = box();
        if (button == 0 && b.contains(mx, my)) { dragging = true; grabX = mx - b.x(); grabY = my - b.y(); return true; }
        return false;
    }

    @Override
    public boolean mouseDragged(double mx, double my, int button, double dx, double dy) {
        if (dragging) { moveTo(mx - grabX, my - grabY); return true; }
        return super.mouseDragged(mx, my, button, dx, dy);
    }

    @Override
    public boolean mouseReleased(double mx, double my, int button) {
        dragging = false;
        return super.mouseReleased(mx, my, button);
    }

    /** Левый верхний угол → доли свободного места (так плашка остаётся на месте при другом размере окна). */
    private void moveTo(double x, double y) {
        Hud.Box b = box();
        double freeX = Math.max(1, this.width - b.w() - Hud.MARGIN * 2), freeY = Math.max(1, this.height - b.h() - Hud.MARGIN * 2);
        fx = Mth.clamp((x - Hud.MARGIN) / freeX, 0, 1);
        fy = Mth.clamp((y - Hud.MARGIN) / freeY, 0, 1);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double scrollX, double scrollY) {
        if (scrollY == 0) return false;
        if (hasShiftDown()) plateW = Mth.clamp(plateW + (scrollY > 0 ? 10 : -10), 110, 400);
        else scale = Mth.clamp(Math.round((scale + (scrollY > 0 ? 0.1 : -0.1)) * 10) / 10.0, 0.5, 3.0);
        return true;
    }

    @Override
    public void onClose() {
        Config.HUD_X.set(fx);
        Config.HUD_Y.set(fy);
        Config.HUD_SCALE.set(scale);
        Config.HUD_WIDTH.set(plateW);
        Config.HUD_ENABLED.set(enabled);
        Config.save();
        this.minecraft.setScreen(parent);
    }

    @Override
    public boolean isPauseScreen() { return false; }
}
