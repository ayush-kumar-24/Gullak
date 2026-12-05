package in.gullak.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.os.Build;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Bridge between the web UI and the payment watcher / capture services. */
@CapacitorPlugin(name = "GullakNative")
public class GullakNativePlugin extends Plugin {

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        r.put("accessibility", isAccessibilityOn(c));
        r.put("notificationAccess", NotificationManagerCompat.getEnabledListenerPackages(c).contains(c.getPackageName()));
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("notifyOpen", GullakCore.flag(c, "notifyOpen", true));
        r.put("notifyClose", GullakCore.flag(c, "notifyClose", true));
        r.put("capture", GullakCore.flag(c, "capture", true));
        Set<String> watched = GullakCore.watched(c);
        JSArray apps = new JSArray();
        for (String[] a : GullakCore.PAYMENT_APPS) {
            JSObject o = new JSObject();
            o.put("id", a[0]);
            o.put("name", a[1]);
            o.put("installed", GullakCore.isInstalled(c, a[0]));
            o.put("watched", watched.contains(a[0]));
            apps.put(o);
        }
        r.put("apps", apps);
        call.resolve(r);
    }

    @PluginMethod
    public void setConfig(PluginCall call) {
        android.content.SharedPreferences.Editor e = GullakCore.prefs(getContext()).edit();
        for (String k : new String[] {"notifyOpen", "notifyClose", "capture"}) {
            Boolean v = call.getBoolean(k);
            if (v != null) e.putBoolean(k, v);
        }
        JSArray pk = call.getArray("packages");
        if (pk != null) {
            Set<String> s = new HashSet<>();
            for (int i = 0; i < pk.length(); i++) s.add(pk.optString(i));
            e.putStringSet("packages", s);
        }
        e.apply();
        call.resolve();
    }

    @PluginMethod
    public void setSummary(PluginCall call) {
        GullakCore.prefs(getContext()).edit().putString("summary", call.getString("text", "")).apply();
        call.resolve();
    }

    @PluginMethod
    public void getPendingAction(PluginCall call) {
        android.content.SharedPreferences p = GullakCore.prefs(getContext());
        String a = p.getString("pending_action", null);
        p.edit().remove("pending_action").apply();
        JSObject r = new JSObject();
        if (a != null) {
            try {
                r = new JSObject(a);
            } catch (Exception ignored) { }
        }
        call.resolve(r);
    }

    @PluginMethod
    public void getCaptured(PluginCall call) {
        JSONArray arr = GullakCore.captured(getContext());
        JSObject r = new JSObject();
        try {
            r.put("items", new JSArray(arr.toString()));
        } catch (Exception e) {
            r.put("items", new JSArray());
        }
        call.resolve(r);
    }

    @PluginMethod
    public void removeCaptured(PluginCall call) {
        String id = call.getString("id");
        if (id != null) GullakCore.removeCaptured(getContext(), id);
        call.resolve();
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        startSettings(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
        call.resolve();
    }

    @PluginMethod
    public void openNotificationAccessSettings(PluginCall call) {
        startSettings(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
        call.resolve();
    }

    @PluginMethod
    public void openAppDetails(PluginCall call) {
        startSettings(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())));
        call.resolve();
    }

    // ---------------- Custom notification sounds ----------------

    private Ringtone previewing;

    @PluginMethod
    public void getSounds(PluginCall call) {
        Context c = getContext();
        GullakSounds.ensureAll(c);
        JSArray kinds = new JSArray();
        for (String k : GullakSounds.KINDS) {
            JSObject o = new JSObject();
            o.put("kind", k);
            o.put("value", GullakSounds.value(c, k));
            o.put("label", GullakSounds.label(c, k));
            o.put("channelId", GullakSounds.channelId(c, k));
            kinds.put(o);
        }
        JSObject r = new JSObject();
        r.put("kinds", kinds);
        r.put("canPickFile", Build.VERSION.SDK_INT >= 29);
        call.resolve(r);
    }

    /** value: "default" | "silent" | "raw:gullak_coin" … */
    @PluginMethod
    public void setSound(PluginCall call) {
        String kind = call.getString("kind");
        String value = call.getString("value", "default");
        String label = call.getString("label", value);
        if (kind == null) { call.reject("kind missing"); return; }
        resolveSet(call, kind, value, label);
    }

    @PluginMethod
    public void pickSystemSound(PluginCall call) {
        String kind = call.getString("kind");
        if (kind == null) { call.reject("kind missing"); return; }
        Intent i = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER);
        i.putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_NOTIFICATION | RingtoneManager.TYPE_RINGTONE | RingtoneManager.TYPE_ALARM);
        i.putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Sound for " + GullakSounds.title(kind));
        i.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true);
        i.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, true);
        Uri cur = GullakSounds.toUri(getContext(), GullakSounds.value(getContext(), kind));
        if (cur != null && !cur.toString().startsWith("android.resource")) i.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, cur);
        startActivityForResult(call, i, "onSystemSoundPicked");
    }

    @ActivityCallback
    private void onSystemSoundPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK || result.getData() == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        Uri uri = result.getData().getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
        String kind = call.getString("kind");
        if (uri == null) {
            resolveSet(call, kind, "silent", "Silent");
        } else if (RingtoneManager.isDefault(uri)) {
            resolveSet(call, kind, "default", "Phone default");
        } else {
            String title = "Phone sound";
            try {
                Ringtone r = RingtoneManager.getRingtone(getContext(), uri);
                if (r != null) title = r.getTitle(getContext());
            } catch (Exception ignored) { }
            resolveSet(call, kind, uri.toString(), title);
        }
    }

    @PluginMethod
    public void pickFileSound(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29) { call.reject("Custom files need Android 10 or newer. Use 'Phone sounds' instead."); return; }
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("audio/*");
        startActivityForResult(call, i, "onFileSoundPicked");
    }

    @ActivityCallback
    private void onFileSoundPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        Uri src = result.getData().getData();
        String kind = call.getString("kind");
        Context c = getContext();
        new Thread(() -> {
            try {
                String[] copied = copyToNotificationSounds(c, src);
                getActivity().runOnUiThread(() -> resolveSet(call, kind, copied[0], copied[1]));
            } catch (Exception e) {
                call.reject("Could not use that file: " + e.getMessage());
            }
        }).start();
    }

    /** Copies the chosen audio into Notifications/Gullak via MediaStore so Android can play it as a notification sound. */
    private static String[] copyToNotificationSounds(Context c, Uri src) throws Exception {
        ContentResolver cr = c.getContentResolver();
        String name = "Custom sound";
        try (Cursor cur = cr.query(src, new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
            if (cur != null && cur.moveToFirst()) {
                String n = cur.getString(0);
                if (n != null) name = n;
                if (!cur.isNull(1) && cur.getLong(1) > 8L * 1024 * 1024) throw new Exception("file is bigger than 8 MB");
            }
        }
        String mime = cr.getType(src);
        if (mime == null) mime = "audio/mpeg";
        ContentValues v = new ContentValues();
        v.put(MediaStore.Audio.Media.DISPLAY_NAME, "Gullak - " + name);
        v.put(MediaStore.Audio.Media.MIME_TYPE, mime);
        v.put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_NOTIFICATIONS + "/Gullak");
        v.put(MediaStore.Audio.Media.IS_NOTIFICATION, 1);
        v.put(MediaStore.Audio.Media.IS_PENDING, 1);
        Uri dst = cr.insert(MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
        if (dst == null) throw new Exception("could not create the sound file");
        try (InputStream in = cr.openInputStream(src); OutputStream out = cr.openOutputStream(dst)) {
            if (in == null || out == null) throw new Exception("could not read the file");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
        v.clear();
        v.put(MediaStore.Audio.Media.IS_PENDING, 0);
        cr.update(dst, v, null, null);
        String label = name.replaceAll("\\.[A-Za-z0-9]{2,4}$", "");
        return new String[] {dst.toString(), label};
    }

    @PluginMethod
    public void previewSound(PluginCall call) {
        Context c = getContext();
        String value = call.getString("value", "default");
        try {
            if (previewing != null) previewing.stop();
            Uri uri = "default".equals(value) ? RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION) : GullakSounds.toUri(c, value);
            if (uri != null) {
                previewing = RingtoneManager.getRingtone(c, uri);
                if (previewing != null) previewing.play();
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Can't play this sound: " + e.getMessage());
        }
    }

    private void resolveSet(PluginCall call, String kind, String value, String label) {
        String id = GullakSounds.set(getContext(), kind, value, label);
        JSObject r = new JSObject();
        r.put("kind", kind);
        r.put("value", value);
        r.put("label", label);
        r.put("channelId", id);
        call.resolve(r);
    }

    private void startSettings(Intent i) {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
    }

    private static boolean isAccessibilityOn(Context c) {
        String enabled = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        if (enabled == null) return false;
        ComponentName cn = new ComponentName(c, PaymentWatchService.class);
        String all = enabled.toLowerCase(Locale.ROOT);
        return all.contains(cn.flattenToString().toLowerCase(Locale.ROOT))
            || all.contains(cn.flattenToShortString().toLowerCase(Locale.ROOT));
    }
}
