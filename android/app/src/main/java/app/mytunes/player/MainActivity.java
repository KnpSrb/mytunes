package app.mytunes.player;

import android.app.UiModeManager;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** Пульт: стрелки и OK передаются странице (на телевизоре — всегда, на других устройствах — если страница включила режим ТВ). */
    static volatile boolean remote = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MtDevicePlugin.class); // телевизор или нет, адрес в Wi‑Fi сети, пульт, экранная клавиатура
        super.onCreate(savedInstanceState);
        UiModeManager ui = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        if ((ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION)
                || getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK)) remote = true;
        // телефон — только вертикально: боком включалась «компьютерная» раскладка, боковая панель наезжала на плеер.
        // Планшеты (от 600 dp по короткой стороне) и телевизор поворачиваются как раньше.
        else if (getResources().getConfiguration().smallestScreenWidthDp < 600)
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
    }

    private void key(String k) { getBridge().getWebView().evaluateJavascript("window.mtKey&&mtKey('" + k + "')", null); }
    private boolean okDown = false, okLong = false;

    @Override
    public void onResume() {
        super.onResume();
        WebView wv = getBridge() == null ? null : getBridge().getWebView();
        if (wv != null) { wv.setFocusable(true); wv.setFocusableInTouchMode(true); wv.requestFocus(); }
    }

    /** Кнопки D-pad Android обрабатывает сам и до страницы они не доходят — отправляем их в MyTunes (window.mtKey). */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (remote && getBridge() != null) {
            String k = null;
            switch (e.getKeyCode()) {
                case KeyEvent.KEYCODE_DPAD_UP: k = "ArrowUp"; break;
                case KeyEvent.KEYCODE_DPAD_DOWN: k = "ArrowDown"; break;
                case KeyEvent.KEYCODE_DPAD_LEFT: k = "ArrowLeft"; break;
                case KeyEvent.KEYCODE_DPAD_RIGHT: k = "ArrowRight"; break;
                case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER: case KeyEvent.KEYCODE_NUMPAD_ENTER: k = "Enter"; break;
            }
            if (k != null) {
                if (k.equals("Enter")) {
                    // OK: короткое нажатие срабатывает при отпускании, удержание — меню действий (как принято на Android TV).
                    // Раньше каждое автоповторение при удержании считалось новым нажатием.
                    if (e.getAction() == KeyEvent.ACTION_DOWN) {
                        if (e.getRepeatCount() == 0) { okDown = true; okLong = false; }
                        else if (okDown && !okLong) { okLong = true; key("ContextMenu"); }
                    } else if (e.getAction() == KeyEvent.ACTION_UP) {
                        if (okDown && !okLong) key("Enter");
                        okDown = false;
                    }
                } else if (e.getAction() == KeyEvent.ACTION_DOWN) key(k);
                return true;
            }
        }
        return super.dispatchKeyEvent(e);
    }
}
