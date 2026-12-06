package app.mytunes.player;

import android.app.UiModeManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.Inet4Address;

/**
 * Сведения об устройстве для страницы MyTunes:
 * tv — запущено на телевизоре (Google TV / Android TV): включается управление пультом;
 * ip — адрес устройства в Wi‑Fi сети: по нему ищется компьютер с MyTunes в той же подсети.
 */
@CapacitorPlugin(name = "MtDevice")
public class MtDevicePlugin extends Plugin {
    @PluginMethod
    public void info(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        UiModeManager ui = (UiModeManager) c.getSystemService(Context.UI_MODE_SERVICE);
        boolean tv = (ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION)
                || c.getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
        r.put("tv", tv);
        String ip = "";
        try {
            ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network n = cm.getActiveNetwork();
            LinkProperties lp = n == null ? null : cm.getLinkProperties(n);
            if (lp != null) for (LinkAddress a : lp.getLinkAddresses())
                if (a.getAddress() instanceof Inet4Address && !a.getAddress().isLoopbackAddress()) { ip = a.getAddress().getHostAddress(); break; }
        } catch (Exception ignored) { }
        r.put("ip", ip);
        // модель — для списка устройств на пульте («Телевизор (Smart TV Pro)»)
        String mf = android.os.Build.MANUFACTURER == null ? "" : android.os.Build.MANUFACTURER, md = android.os.Build.MODEL == null ? "" : android.os.Build.MODEL;
        r.put("model", tv || md.toLowerCase().startsWith(mf.toLowerCase()) ? md : (mf.isEmpty() ? md : Character.toUpperCase(mf.charAt(0)) + mf.substring(1) + " " + md));
        call.resolve(r);
    }

    /** Режим пульта включён страницей (для проверки на телефоне); на телевизоре он включён всегда. */
    @PluginMethod
    public void setRemote(PluginCall call) {
        MainActivity.remote = MainActivity.remote || Boolean.TRUE.equals(call.getBoolean("on", false));
        call.resolve();
    }

    /* ---------- визуализатор на отдельной поверхности (см. MtViz) ---------- */
    private MtViz viz;

    /** Показать/скрыть визуализатор: on, x, y, w, h — место столбиков на странице (в точках), color — цвет акцента. */
    @PluginMethod
    public void vizShow(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        float x = call.getFloat("x", 0f), y = call.getFloat("y", 0f), w = call.getFloat("w", 0f), h = call.getFloat("h", 0f);
        int col = 0xFF1DB954;
        try { col = android.graphics.Color.parseColor(call.getString("color", "#1DB954")); } catch (Exception ignored) { }
        final int c = col | 0xFF000000;
        getActivity().runOnUiThread(() -> {
            if (viz == null && on) viz = new MtViz(getActivity());
            if (viz != null) viz.show(on, x, y, w, h, c);
            call.resolve();
        });
    }

    /** Уровни 64 полос спектра (base64, по байту на полосу) — страница шлёт ~30 раз в секунду, без ответа. */
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void vizFrame(PluginCall call) {
        MtViz v = viz; String b = call.getString("b");
        if (v != null && b != null) try { v.frame(android.util.Base64.decode(b, android.util.Base64.DEFAULT)); } catch (Exception ignored) { }
    }

    @Override
    protected void handleOnPause() { super.handleOnPause(); if (viz != null) viz.show(false, 0, 0, 0, 0, 0xFF1DB954); }

    @Override
    protected void handleOnDestroy() { super.handleOnDestroy(); if (viz != null) { viz.release(); viz = null; } }

    /** OK на поле ввода: показать экранную клавиатуру телевизора. */
    @PluginMethod
    public void showKeyboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            android.webkit.WebView wv = getBridge().getWebView(); wv.requestFocus();
            android.view.inputmethod.InputMethodManager imm = (android.view.inputmethod.InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) imm.showSoftInput(wv, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
            call.resolve();
        });
    }
}
