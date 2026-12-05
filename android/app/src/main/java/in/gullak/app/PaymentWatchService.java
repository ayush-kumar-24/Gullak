package in.gullak.app;

import android.accessibilityservice.AccessibilityService;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;

import org.json.JSONObject;

/**
 * Watches which app is in the foreground (window-state changes only, no screen content is read).
 * Posts a budget check when a payment app opens and a "log it" reminder when it closes.
 */
public class PaymentWatchService extends AccessibilityService {

    private static final long CLOSE_DELAY_MS = 2500;      // ignore quick hops (PIN pad, share sheet…)
    private static final long CAPTURE_SUPPRESS_MS = 3 * 60_000; // a captured payment replaces the close reminder

    private final Handler handler = new Handler(Looper.getMainLooper());
    private String current;          // payment app currently in front
    private Runnable pendingClose;

    @Override
    public void onAccessibilityEvent(AccessibilityEvent e) {
        if (e == null || e.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || e.getPackageName() == null) return;
        String pkg = e.getPackageName().toString();
        if (isTransient(pkg)) return;

        if (pkg.equals(getPackageName())) {
            // User came to Gullak itself: no reminder needed
            cancelPendingClose();
            if (current != null) GullakCore.cancel(this, GullakCore.ID_OPEN);
            current = null;
            return;
        }

        if (GullakCore.watched(this).contains(pkg)) {
            cancelPendingClose();
            if (!pkg.equals(current)) {
                current = pkg;
                onPaymentAppOpened(pkg);
            }
        } else if (current != null && pendingClose == null) {
            final String left = current;
            pendingClose = () -> {
                pendingClose = null;
                current = null;
                onPaymentAppClosed(left);
            };
            handler.postDelayed(pendingClose, CLOSE_DELAY_MS);
        }
    }

    private void cancelPendingClose() {
        if (pendingClose != null) {
            handler.removeCallbacks(pendingClose);
            pendingClose = null;
        }
    }

    private boolean isTransient(String pkg) {
        return pkg.equals("android")
            || pkg.equals("com.android.systemui")
            || pkg.equals("com.google.android.gms")
            || pkg.equals("com.google.android.permissioncontroller")
            || pkg.contains("inputmethod")
            || pkg.contains("keyboard")
            || pkg.equals("com.samsung.android.honeyboard")
            || pkg.equals("com.touchtype.swiftkey");
    }

    private void onPaymentAppOpened(String pkg) {
        if (!GullakCore.flag(this, "notifyOpen", true)) return;
        String summary = GullakCore.prefs(this).getString("summary", "Open Gullak to see your budget.");
        GullakCore.post(this, GullakCore.CH_OPEN, GullakCore.ID_OPEN,
            "🐷 Budget check · " + GullakCore.appName(pkg),
            summary,
            GullakCore.openApp(this, 1, null),
            10 * 60_000);
    }

    private void onPaymentAppClosed(String pkg) {
        GullakCore.cancel(this, GullakCore.ID_OPEN);
        if (!GullakCore.flag(this, "notifyClose", true)) return;
        long lastCapture = GullakCore.prefs(this).getLong("last_capture_ts", 0);
        if (System.currentTimeMillis() - lastCapture < CAPTURE_SUPPRESS_MS) return;
        String name = GullakCore.appName(pkg);
        JSONObject action = new JSONObject();
        try {
            action.put("action", "add");
            action.put("type", "expense");
            action.put("note", name);
        } catch (Exception ignored) { }
        GullakCore.post(this, GullakCore.CH_PAY, GullakCore.ID_CLOSE,
            "Paid something on " + name + "?",
            "Tap to log it in Gullak before you forget.",
            GullakCore.openApp(this, 2, action),
            60 * 60_000);
    }

    @Override
    public void onInterrupt() { }
}
