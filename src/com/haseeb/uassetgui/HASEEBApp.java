package com.haseeb.uassetgui;

import android.app.Application;
import android.os.Environment;

import java.io.File;
import java.io.FileWriter;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.Date;

/**
 * Installs a crash handler so that if the app ever dies we get the exact reason
 * saved to Download/HASEEB/crash.txt (and to the app's own files folder).
 */
public class HASEEBApp extends Application {

    @Override
    public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler def = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            public void uncaughtException(Thread t, Throwable e) {
                try {
                    StringWriter sw = new StringWriter();
                    PrintWriter pw = new PrintWriter(sw);
                    pw.println("HASEEB UASSETGUI crash");
                    pw.println("time: " + new Date());
                    pw.println("android: " + android.os.Build.VERSION.RELEASE
                            + " (API " + android.os.Build.VERSION.SDK_INT + ")");
                    pw.println("device: " + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL);
                    pw.println("--------------------------------------------");
                    e.printStackTrace(pw);
                    pw.flush();
                    String txt = sw.toString();
                    android.util.Log.e("HASEEB", txt);
                    write(new File(Environment.getExternalStorageDirectory(), "Download/HASEEB"), txt);
                    write(getExternalFilesDir(null), txt);
                } catch (Throwable ignore) { }
                if (def != null) def.uncaughtException(t, e);
            }
        });
    }

    private void write(File dir, String txt) {
        try {
            if (dir == null) return;
            dir.mkdirs();
            FileWriter fw = new FileWriter(new File(dir, "crash.txt"));
            fw.write(txt);
            fw.close();
        } catch (Throwable t) { }
    }
}
