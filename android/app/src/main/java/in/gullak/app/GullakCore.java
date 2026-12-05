package in.gullak.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.NumberFormat;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Shared state and helpers for the payment-app watcher, payment capture and the JS plugin. */
final class GullakCore {
    private GullakCore() {}

    static final String PREFS = "gullak_native";
    static final String CH_OPEN = "gullak_open";
    static final String CH_PAY = "gullak_pay";
    static final int ID_OPEN = 7001;
    static final int ID_CLOSE = 7002;
    static final int ID_CAPTURE_BASE = 7100;
    static final String EXTRA_ACTION = "gullak_action";

    /** Known UPI / wallet / bank apps in India: {package, display name}. */
    static final String[][] PAYMENT_APPS = {
        {"com.google.android.apps.nbu.paisa.user", "Google Pay"},
        {"com.phonepe.app", "PhonePe"},
        {"net.one97.paytm", "Paytm"},
        {"in.org.npci.upiapp", "BHIM"},
        {"com.dreamplug.androidapp", "CRED"},
        {"money.super.payments", "super.money"},
        {"com.naviapp", "Navi"},
        {"com.mobikwik_new", "MobiKwik"},
        {"com.freecharge.android", "Freecharge"},
        {"in.amazon.mShop.android.shopping", "Amazon"},
        {"com.sbi.lotusintouch", "SBI YONO"},
        {"com.csam.icici.bank.imobile", "ICICI iMobile"},
        {"com.snapwork.hdfc", "HDFC Bank"},
        {"com.msf.kbank.mobile", "Kotak"},
        {"com.axis.mobile", "Axis Mobile"},
    };

    /** SMS apps whose bank debit/credit messages we parse. */
    static final String[] SMS_APPS = {
        "com.google.android.apps.messaging",
        "com.samsung.android.messaging",
        "com.android.mms",
        "com.android.messaging",
        "com.truecaller",
    };

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean flag(Context c, String key, boolean def) {
        return prefs(c).getBoolean(key, def);
    }

    static Set<String> watched(Context c) {
        Set<String> s = prefs(c).getStringSet("packages", null);
        if (s != null) return new HashSet<>(s);
        Set<String> all = new HashSet<>();
        for (String[] a : PAYMENT_APPS) all.add(a[0]);
        return all;
    }

    static boolean isKnownPaymentApp(String pkg) {
        for (String[] a : PAYMENT_APPS) if (a[0].equals(pkg)) return true;
        return false;
    }

    static boolean isSmsApp(String pkg) {
        for (String s : SMS_APPS) if (s.equals(pkg)) return true;
        return false;
    }

    static String appName(String pkg) {
        for (String[] a : PAYMENT_APPS) if (a[0].equals(pkg)) return a[1];
        return "the app";
    }

    static boolean isInstalled(Context c, String pkg) {
        try {
            c.getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    static String money(double v) {
        NumberFormat f = NumberFormat.getCurrencyInstance(new Locale("en", "IN"));
        f.setMaximumFractionDigits(v == Math.floor(v) ? 0 : 2);
        return f.format(v);
    }

    static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH_OPEN) == null) {
            NotificationChannel ch = new NotificationChannel(CH_OPEN, "Budget check (payment app opened)", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Shows your remaining budget when you open a payment app");
            nm.createNotificationChannel(ch);
        }
        if (nm.getNotificationChannel(CH_PAY) == null) {
            NotificationChannel ch = new NotificationChannel(CH_PAY, "Log your payment", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Reminders after closing a payment app and detected payments");
            nm.createNotificationChannel(ch);
        }
    }

    static boolean canNotify(Context c) {
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        return NotificationManagerCompat.from(c).areNotificationsEnabled();
    }

    /** Intent that opens Gullak; if action is non-null the JS side receives it (e.g. open the add-entry sheet). */
    static PendingIntent openApp(Context c, int requestCode, JSONObject action) {
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (action != null) i.putExtra(EXTRA_ACTION, action.toString());
        return PendingIntent.getActivity(c, requestCode, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static void post(Context c, String channel, int id, String title, String text, PendingIntent pi, long timeoutMs) {
        if (!canNotify(c)) return;
        ensureChannels(c);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, channel)
            .setSmallIcon(R.drawable.ic_stat_gullak)
            .setColor(0xFF22C99B)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(CH_PAY.equals(channel) ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT);
        if (timeoutMs > 0) b.setTimeoutAfter(timeoutMs);
        try {
            NotificationManagerCompat.from(c).notify(id, b.build());
        } catch (SecurityException ignored) {
            // Permission revoked between check and post
        }
    }

    static void cancel(Context c, int id) {
        NotificationManagerCompat.from(c).cancel(id);
    }

    /** Saves the action carried by a notification tap so JS can pick it up on resume. */
    static void stashAction(Context c, Intent intent) {
        if (intent == null) return;
        String a = intent.getStringExtra(EXTRA_ACTION);
        if (a == null) return;
        prefs(c).edit().putString("pending_action", a).apply();
        intent.removeExtra(EXTRA_ACTION);
    }

    // ---- Captured payments queue (shown in the app as "Detected payments") ----

    static synchronized JSONArray captured(Context c) {
        try {
            return new JSONArray(prefs(c).getString("captured", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static synchronized void saveCaptured(Context c, JSONArray arr) {
        prefs(c).edit().putString("captured", arr.toString()).apply();
    }

    static synchronized void removeCaptured(Context c, String id) {
        JSONArray arr = captured(c), out = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null && !id.equals(o.optString("id"))) out.put(o);
        }
        saveCaptured(c, out);
    }
}
