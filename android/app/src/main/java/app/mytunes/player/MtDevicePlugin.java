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
        call.resolve(r);
    }

    /** Режим пульта включён страницей (для проверки на телефоне); на телевизоре он включён всегда. */
    @PluginMethod
    public void setRemote(PluginCall call) {
        MainActivity.remote = MainActivity.remote || Boolean.TRUE.equals(call.getBoolean("on", false));
        call.resolve();
    }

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
