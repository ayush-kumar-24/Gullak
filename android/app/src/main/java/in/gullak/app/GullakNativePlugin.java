package in.gullak.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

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
