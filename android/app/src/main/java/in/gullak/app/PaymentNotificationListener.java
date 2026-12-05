package in.gullak.app;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Reads notifications from payment apps and bank SMS apps only, detects "₹X paid to Y" /
 * "₹X credited", and offers a pre-filled Gullak entry. Nothing leaves the phone.
 */
public class PaymentNotificationListener extends NotificationListenerService {

    private static final long DEDUPE_MS = 3 * 60_000; // UPI app + bank SMS often report the same payment

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            handle(sbn);
        } catch (Exception ignored) {
            // Never crash the listener on an odd notification
        }
    }

    private void handle(StatusBarNotification sbn) throws Exception {
        if (sbn == null || !GullakCore.flag(this, "capture", true)) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName())) return;
        boolean sms = GullakCore.isSmsApp(pkg);
        boolean payApp = GullakCore.isKnownPaymentApp(pkg) || GullakCore.watched(this).contains(pkg);
        if (!sms && !payApp) return;

        Notification n = sbn.getNotification();
        if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle ex = n.extras;
        String title = str(ex, Notification.EXTRA_TITLE);
        String body = str(ex, Notification.EXTRA_BIG_TEXT);
        if (body.isEmpty()) body = str(ex, Notification.EXTRA_TEXT);

        PaymentParser.Result r = PaymentParser.parse(title + " . " + body, sms);
        if (r == null) return;

        long now = System.currentTimeMillis();
        JSONArray queue = GullakCore.captured(this);
        for (int i = 0; i < queue.length(); i++) {
            JSONObject o = queue.optJSONObject(i);
            if (o != null && o.optString("type").equals(r.type)
                && Math.abs(o.optDouble("amount") - r.amount) < 0.01
                && now - o.optLong("ts") < DEDUPE_MS) {
                return;
            }
        }

        String source = sms ? "Bank SMS" : GullakCore.appName(pkg);
        String id = Long.toString(now, 36);
        JSONObject item = new JSONObject();
        item.put("id", id);
        item.put("ts", now);
        item.put("type", r.type);
        item.put("amount", r.amount);
        item.put("note", r.party);
        item.put("source", source);
        queue.put(item);
        while (queue.length() > 30) queue.remove(0);
        GullakCore.saveCaptured(this, queue);
        GullakCore.prefs(this).edit().putLong("last_capture_ts", now).apply();

        // A detected payment replaces the generic "paid something?" reminder
        GullakCore.cancel(this, GullakCore.ID_CLOSE);

        JSONObject action = new JSONObject();
        action.put("action", "add");
        action.put("type", r.type);
        action.put("amount", r.amount);
        action.put("note", r.party);
        action.put("capId", id);

        boolean expense = "expense".equals(r.type);
        String title2 = (expense ? "💸 " : "💰 ") + GullakCore.money(r.amount)
            + (expense ? " paid" : " received")
            + (r.party.isEmpty() ? "" : (expense ? " to " : " from ") + r.party);
        int nid = GullakCore.ID_CAPTURE_BASE + (int) (now % 50);
        GullakCore.post(this, GullakCore.CH_PAY, nid, title2,
            "Tap to log it in Gullak · via " + source,
            GullakCore.openApp(this, 100 + (int) (now % 1000), action),
            6 * 60 * 60_000L);
    }

    private static String str(Bundle b, String key) {
        if (b == null) return "";
        CharSequence cs = b.getCharSequence(key);
        return cs == null ? "" : cs.toString();
    }
}
