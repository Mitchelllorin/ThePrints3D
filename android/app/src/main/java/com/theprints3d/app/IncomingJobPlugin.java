package com.theprints3d.app;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * A JOB FILE OPENED FROM OUTSIDE THE APP (Mitchell, 9 Dec 2026).
 *
 * Someone texts or emails a .prints3d.json; tapping it (or sharing it to
 * ThePrints3D) launches the app with that file in the intent. This keeps the
 * file's address until the page asks for it with take(), and tells a page that
 * is already running with a "jobFile" event. The page then loads it as a job
 * (incomingJob.ts → importJobFile).
 */
@CapacitorPlugin(name = "IncomingJob")
public class IncomingJobPlugin extends Plugin {

    /** A job file bigger than this is not a job file. */
    private static final int MAX_BYTES = 64 * 1024 * 1024;

    private Uri pending;

    @Override
    public void load() {
        capture(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (capture(intent)) {
            notifyListeners("jobFile", new JSObject(), true);
        }
    }

    private boolean capture(Intent intent) {
        if (intent == null) return false;
        Uri uri = null;
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            Object extra = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (extra instanceof Uri) uri = (Uri) extra;
        }
        if (uri == null) return false;
        pending = uri;
        // Taken once: a rotation or a resume must not load the same file again.
        intent.setAction(Intent.ACTION_MAIN);
        intent.setData(null);
        intent.removeExtra(Intent.EXTRA_STREAM);
        return true;
    }

    @PluginMethod
    public void take(PluginCall call) {
        Uri uri = pending;
        pending = null;
        JSObject ret = new JSObject();
        if (uri == null) {
            call.resolve(ret);
            return;
        }
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) throw new Exception("no stream");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            int total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_BYTES) {
                    ret.put("error", "That file is too big to be a saved job.");
                    call.resolve(ret);
                    return;
                }
                out.write(buf, 0, n);
            }
            ret.put("text", new String(out.toByteArray(), StandardCharsets.UTF_8));
            ret.put("name", displayName(uri));
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("error", "That file could not be read.");
            call.resolve(ret);
        }
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
            // Some providers have no name column; the name is only for the message.
        }
        String last = uri.getLastPathSegment();
        return last != null ? last : "";
    }
}
