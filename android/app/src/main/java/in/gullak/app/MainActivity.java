package in.gullak.app;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GullakNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        GullakCore.stashAction(this, getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        GullakCore.stashAction(this, intent);
    }
}
