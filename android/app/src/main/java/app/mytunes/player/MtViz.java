package app.mytunes.player;

import android.app.Activity;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.PorterDuff;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.view.Choreographer;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

/**
 * Визуализатор спектра для телевизора — рисуется не страницей, а отдельной поверхностью Android поверх неё.
 *
 * Почему так: у телевизора слабый процессор, и каждый кадр, нарисованный внутри страницы, заставляет WebView
 * заново собрать весь экран — 60 раз в секунду он не успевает. Отдельная поверхность (SurfaceView) складывается
 * с экраном системой, а страница в это время не перерисовывается вовсе. Поэтому столбики идут ровно с частотой
 * экрана (60 кадров/с), а страница лишь ~30 раз в секунду передаёт сюда 64 числа — уровни полос спектра.
 * Между этими посылками столбики плавно догоняют новые значения (поднимаются быстро, опадают медленно).
 */
final class MtViz implements SurfaceHolder.Callback, Choreographer.FrameCallback {
    private static final int N = 64;
    private final Activity act;
    private final SurfaceView view;
    private final HandlerThread thread = new HandlerThread("mt-viz");
    private final Handler h;
    private final Paint paint = new Paint();
    private final float[] target = new float[N], shown = new float[N];
    private volatile SurfaceHolder holder;
    private volatile boolean on;            // страница хочет видеть визуализатор
    private volatile long lastData;          // когда пришли последние уровни
    private volatile int color = 0xFF1DB954;
    private boolean running;                 // идёт ли цикл кадров (только в потоке mt-viz)
    private long lastFrame;
    private float density;

    MtViz(Activity act) {
        this.act = act;
        density = act.getResources().getDisplayMetrics().density;
        thread.start(); h = new Handler(thread.getLooper());
        paint.setAntiAlias(false);
        view = new SurfaceView(act);
        view.setZOrderOnTop(true);                                   // поверх страницы
        view.getHolder().setFormat(PixelFormat.TRANSLUCENT);         // прозрачный фон — виден градиент страницы
        view.getHolder().addCallback(this);
        view.setVisibility(View.GONE);
        ((ViewGroup) act.findViewById(android.R.id.content)).addView(view, new FrameLayout.LayoutParams(1, 1));
    }

    /** Показать/скрыть и поставить на место (координаты в точках страницы). Вызывается из потока интерфейса. */
    void show(boolean show, float x, float y, float w, float hgt, int col) {
        color = col;
        if (show && w > 2 && hgt > 2) {
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) view.getLayoutParams();
            int L = Math.round(x * density), T = Math.round(y * density), W = Math.round(w * density), H = Math.round(hgt * density);
            if (lp.leftMargin != L || lp.topMargin != T || lp.width != W || lp.height != H) {
                lp.leftMargin = L; lp.topMargin = T; lp.width = W; lp.height = H; lp.gravity = android.view.Gravity.TOP | android.view.Gravity.START;
                view.setLayoutParams(lp);
            }
            if (view.getVisibility() != View.VISIBLE) view.setVisibility(View.VISIBLE);
            on = true;
        } else {
            on = false;
            if (view.getVisibility() != View.GONE) view.setVisibility(View.GONE);
        }
        h.post(this::kick);
    }

    /** Новые уровни полос (0…255) от страницы. Можно звать из любого потока. */
    void frame(byte[] b) {
        h.post(() -> {
            for (int i = 0; i < N; i++) target[i] = i < b.length ? (b[i] & 0xFF) / 255f : 0f;
            lastData = SystemClock.uptimeMillis();
            kick();
        });
    }

    void release() {
        on = false;
        h.post(() -> { running = false; Choreographer.getInstance().removeFrameCallback(this); thread.quitSafely(); });
        act.runOnUiThread(() -> { ViewGroup p = (ViewGroup) view.getParent(); if (p != null) p.removeView(view); });
    }

    /** Запустить цикл кадров, если он стоит (поток mt-viz). */
    private void kick() {
        if (!running && on && holder != null) { running = true; lastFrame = 0; Choreographer.getInstance().postFrameCallback(this); }
    }

    @Override
    public void doFrame(long frameTimeNanos) {
        if (!running) return;
        SurfaceHolder sh = holder;
        if (!on || sh == null) { running = false; return; }
        long nowMs = frameTimeNanos / 1_000_000L;
        float steps = lastFrame == 0 ? 1f : Math.max(0.5f, Math.min(4f, (nowMs - lastFrame) / 16.667f)); lastFrame = nowMs;
        // уровни перестали приходить (пауза, конец трека) — столбики плавно опускаются
        boolean stale = SystemClock.uptimeMillis() - lastData > 250;
        float up = 1f - (float) Math.pow(0.45, steps), down = 1f - (float) Math.pow(0.88, steps);
        float sum = 0;
        for (int i = 0; i < N; i++) {
            float t = stale ? 0f : target[i], v = shown[i];
            v += (t - v) * (t > v ? up : down);
            shown[i] = v; sum += v;
        }
        Canvas c = null;
        try {
            c = Build.VERSION.SDK_INT >= 26 ? sh.lockHardwareCanvas() : sh.lockCanvas();
            if (c != null) {
                c.drawColor(0, PorterDuff.Mode.CLEAR);
                float w = c.getWidth(), hh = c.getHeight(), bw = w / N, gap = density, minH = 2 * density;
                int rgb = color & 0xFFFFFF;
                for (int i = 0; i < N; i++) {
                    float v = Math.min(1f, shown[i]), bh = Math.max(minH, v * hh);
                    paint.setColor(((int) ((0.4f + v * 0.6f) * 255) << 24) | rgb);
                    c.drawRect(i * bw + gap, hh - bh, (i + 1) * bw - gap, hh, paint);
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) try { sh.unlockCanvasAndPost(c); } catch (Exception ignored) { }
        }
        // всё затихло и новых уровней нет — кадры больше не нужны (экономим процессор), до следующей посылки
        if (stale && sum < 0.02f * N * 0.1f) { running = false; return; }
        Choreographer.getInstance().postFrameCallback(this);
    }

    @Override public void surfaceCreated(SurfaceHolder sh) { holder = sh; h.post(this::kick); }
    @Override public void surfaceChanged(SurfaceHolder sh, int f, int w, int hgt) { holder = sh; h.post(this::kick); }
    @Override public void surfaceDestroyed(SurfaceHolder sh) {
        holder = null;
        // дождаться, пока поток кадров отпустит поверхность
        final Object lock = new Object();
        synchronized (lock) { h.post(() -> { running = false; synchronized (lock) { lock.notifyAll(); } }); try { lock.wait(300); } catch (InterruptedException ignored) { } }
    }
}
