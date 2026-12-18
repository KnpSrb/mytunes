package app.mytunes.mc;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.config.ModConfig;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.client.event.RegisterGuiLayersEvent;
import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;
import net.neoforged.neoforge.client.gui.ConfigurationScreen;
import net.neoforged.neoforge.client.gui.IConfigScreenFactory;
import net.neoforged.neoforge.client.gui.VanillaGuiLayers;
import net.neoforged.neoforge.common.NeoForge;
import org.lwjgl.glfw.GLFW;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * MyTunes для Minecraft — только клиент. Показывает, что играет в MyTunes на этом компьютере:
 * плашку на экране и строки текста песни в мире. На сервер ставить не нужно, пакетов на сервер не отправляет.
 */
@Mod(value = MyTunesMod.ID, dist = Dist.CLIENT)
public final class MyTunesMod {
    public static final String ID = "mytunes";
    static final Logger LOG = LoggerFactory.getLogger("MyTunes");

    static final KeyMapping EDIT_HUD = new KeyMapping("key.mytunes.edit_hud", InputConstants.Type.KEYSYM, GLFW.GLFW_KEY_RIGHT_BRACKET, "key.categories.mytunes");
    static final KeyMapping TOGGLE_LYRICS = new KeyMapping("key.mytunes.toggle_lyrics", InputConstants.Type.KEYSYM, GLFW.GLFW_KEY_LEFT_BRACKET, "key.categories.mytunes");
    static final KeyMapping TOGGLE_HUD = new KeyMapping("key.mytunes.toggle_hud", InputConstants.Type.KEYSYM, GLFW.GLFW_KEY_UNKNOWN, "key.categories.mytunes");

    public MyTunesMod(IEventBus modBus, ModContainer container) {
        container.registerConfig(ModConfig.Type.CLIENT, Config.SPEC);
        container.registerExtensionPoint(IConfigScreenFactory.class, ConfigurationScreen::new);

        modBus.addListener(RegisterKeyMappingsEvent.class, e -> {
            e.register(EDIT_HUD);
            e.register(TOGGLE_LYRICS);
            e.register(TOGGLE_HUD);
        });
        modBus.addListener(RegisterGuiLayersEvent.class, e ->
                e.registerAbove(VanillaGuiLayers.HOTBAR, ResourceLocation.fromNamespaceAndPath(ID, "now_playing"), Hud::renderLayer));

        NeoForge.EVENT_BUS.addListener(RenderLevelStageEvent.class, WorldLyrics::render);
        NeoForge.EVENT_BUS.addListener(ClientTickEvent.Post.class, e -> onTick());

        NowPlaying.start();
    }

    private static void onTick() {
        Minecraft mc = Minecraft.getInstance();
        while (EDIT_HUD.consumeClick()) mc.setScreen(new HudEditScreen(mc.screen));
        while (TOGGLE_LYRICS.consumeClick()) {
            boolean on = !Config.get(Config.LYRICS_ENABLED);
            Config.LYRICS_ENABLED.set(on);
            Config.save();
            say(mc, on ? "mytunes.msg.lyrics_on" : "mytunes.msg.lyrics_off");
        }
        while (TOGGLE_HUD.consumeClick()) {
            boolean on = !Config.get(Config.HUD_ENABLED);
            Config.HUD_ENABLED.set(on);
            Config.save();
            say(mc, on ? "mytunes.msg.hud_on" : "mytunes.msg.hud_off");
        }
    }

    private static void say(Minecraft mc, String key) {
        if (mc.player != null) mc.player.displayClientMessage(Component.translatable(key), true);
    }
}
