package com.theprints3d.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Opens a .prints3d.json tapped or shared from another app. See the plugin.
        registerPlugin(IncomingJobPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
