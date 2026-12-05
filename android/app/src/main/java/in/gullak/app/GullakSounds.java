package in.gullak.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;

/**
 * One notification channel per kind of notification, each with its own sound.
 * Android fixes a channel's sound once created, so changing the sound deletes the
 * channel and creates a new one with a bumped version (gullak_<kind>_v<N>).
 */
final class GullakSounds {
    private GullakSounds() {}

    static final String[] KINDS = {"reminders", "alerts", "budget", "payment"};

    static String title(String kind) {
        switch (kind) {
            case "reminders": return "Reminders (daily & month-end)";
            case "alerts": return "Budget alerts (80% / 100%)";
            case "budget": return "Budget check (payment app opened)";
            default: return "Log your payment (app closed / payment detected)";
        }
    }

    private static int importance(String kind) {
        return ("alerts".equals(kind) || "payment".equals(kind)) ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_DEFAULT;
    }

    static String defaultValue(String kind) {
        switch (kind) {
            case "reminders": return "raw:gullak_chime";
            case "alerts": return "raw:gullak_kaching";
            case "budget": return "raw:gullak_pop";
            default: return "raw:gullak_coin";
        }
    }

    static String defaultLabel(String kind) {
        switch (kind) {
            case "reminders": return "Gullak chime";
            case "alerts": return "Ka-ching";
            case "budget": return "Pop";
            default: return "Coin drop";
        }
    }

    static String value(Context c, String kind) {
        return GullakCore.prefs(c).getString("sound_" + kind, defaultValue(kind));
    }

    static String label(Context c, String kind) {
        return GullakCore.prefs(c).getString("sound_" + kind + "_label", defaultLabel(kind));
    }

    static String channelId(Context c, String kind) {
        int v = GullakCore.prefs(c).getInt("ch_" + kind + "_v", 1);
        return "gullak_" + kind + "_v" + v;
    }

    /** "raw:name" → bundled sound, "default" → phone default, "silent" → none, otherwise a content:// URI. */
    static Uri toUri(Context c, String value) {
        if (value == null || "default".equals(value) || "silent".equals(value)) return null;
        if (value.startsWith("raw:")) return Uri.parse("android.resource://" + c.getPackageName() + "/raw/" + value.substring(4));
        return Uri.parse(value);
    }

    /** Returns the channel id for this kind, creating the channel if needed. */
    static String ensure(Context c, String kind) {
        String id = channelId(c, kind);
        if (Build.VERSION.SDK_INT < 26) return id;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        // Clean up channels from older app versions
        for (String old : new String[] {"gullak_open", "gullak_pay"}) {
            if (nm.getNotificationChannel(old) != null) nm.deleteNotificationChannel(old);
        }
        if (nm.getNotificationChannel(id) == null) {
            NotificationChannel ch = new NotificationChannel(id, title(kind), importance(kind));
            String v = value(c, kind);
            if ("silent".equals(v)) {
                ch.setSound(null, null);
            } else if (!"default".equals(v)) {
                AudioAttributes aa = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                ch.setSound(toUri(c, v), aa);
            }
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        }
        return id;
    }

    static void ensureAll(Context c) {
        for (String k : KINDS) ensure(c, k);
    }

    /** Saves a new sound for a kind and rebuilds its channel. Returns the new channel id. */
    static String set(Context c, String kind, String value, String label) {
        SharedPreferences p = GullakCore.prefs(c);
        String oldId = channelId(c, kind);
        int v = p.getInt("ch_" + kind + "_v", 1) + 1;
        p.edit()
            .putString("sound_" + kind, value)
            .putString("sound_" + kind + "_label", label)
            .putInt("ch_" + kind + "_v", v)
            .commit();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm.getNotificationChannel(oldId) != null) nm.deleteNotificationChannel(oldId);
        }
        return ensure(c, kind);
    }
}
