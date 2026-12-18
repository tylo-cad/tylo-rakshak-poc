package in.tylo.rakshak;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

/**
 * अनुमति-द्वार: ऐप खुलते ही, वेब-ऐप से पहले, Android की असली अनुमतियाँ एक जगह माँगता है।
 * सटीक लोकेशन ज़रूरी है; बाकी न मिलें तो भी ऐप चलता है।
 * किसी अनुमति को "दोबारा न पूछें" के साथ मना किया गया हो, तो "सेटिंग खोलें" बटन आता है।
 * लॉक-स्क्रीन पर पूरी स्क्रीन (Android 14+) के लिए "विशेष ऐप ऐक्सेस" वाला पन्ना खुलता है।
 * सारे शब्द res/values-xx/strings.xml से आते हैं (hi, en, bn, mr, ta)।
 */
public class PermissionGateActivity extends Activity {

    private static final String PREFS = "rakshak_gate";
    private static final int REQ_BASE = 100;

    // रंग, वेब-ऐप के :root जैसे ही (क्रीम रंग)
    private static final int BG = Color.parseColor("#F7F1E3");
    private static final int CARD = Color.parseColor("#FFFBF2");
    private static final int LINE = Color.parseColor("#E6DCC8");
    private static final int INK = Color.parseColor("#13202B");
    private static final int INK2 = Color.parseColor("#4A5560");
    private static final int ACCENT = Color.parseColor("#B83A0B");
    private static final int OK = Color.parseColor("#1E6B3A");

    /** एक अनुमति: नाम, Android की अनुमतियाँ, कब से लागू, ज़रूरी या नहीं */
    private static final class Perm {
        final String key; final String[] perms; final int minApi; final boolean required;
        final int title; final int why;
        Perm(String key, String[] perms, int minApi, boolean required, int title, int why) {
            this.key = key; this.perms = perms; this.minApi = minApi; this.required = required;
            this.title = title; this.why = why;
        }
    }

    private Perm[] list;
    private LinearLayout cards;
    private Button cont;
    private TextView needNote;
    private SharedPreferences prefs;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        list = new Perm[] {
            new Perm("loc", new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION },
                1, true, R.string.p_loc_h, R.string.p_loc_why),
            new Perm("bg", new String[] { "android.permission.ACCESS_BACKGROUND_LOCATION" },
                29, false, R.string.p_bg_h, R.string.p_bg_why),
            new Perm("mic", new String[] { Manifest.permission.RECORD_AUDIO },
                1, false, R.string.p_mic_h, R.string.p_mic_why),
            new Perm("notif", new String[] { "android.permission.POST_NOTIFICATIONS" },
                33, false, R.string.p_notif_h, R.string.p_notif_why),
            new Perm("sms", new String[] { Manifest.permission.SEND_SMS },
                1, false, R.string.p_sms_h, R.string.p_sms_why),
            new Perm("call", new String[] { Manifest.permission.CALL_PHONE },
                1, false, R.string.p_call_h, R.string.p_call_why),
            new Perm("fsi", new String[0], 34, false, R.string.p_fsi_h, R.string.p_fsi_why),
        };

        // पहले "आगे बढ़ें" दबा चुके हों और सटीक लोकेशन मिली हो, तो सीधे ऐप खोलें
        if (prefs.getBoolean("done", false) && granted(list[0])) { openApp(); return; }
        buildUi();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (cards != null) render(); // सेटिंग से लौटने पर नई स्थिति दिखाएँ
    }

    // ---------- स्थिति ----------

    private boolean applies(Perm p) { return Build.VERSION.SDK_INT >= p.minApi; }

    private boolean granted(Perm p) {
        if (!applies(p)) return true;
        if (p.key.equals("fsi")) {
            if (Build.VERSION.SDK_INT < 34) return true;
            NotificationManager nm = getSystemService(NotificationManager.class);
            return nm != null && nm.canUseFullScreenIntent();
        }
        for (String s : p.perms) {
            // लोकेशन में "अनुमानित" (coarse) भर मिलना काफ़ी नहीं: सटीक (fine) चाहिए
            if (s.equals(Manifest.permission.ACCESS_COARSE_LOCATION)) continue;
            if (ContextCompat.checkSelfPermission(this, s) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return true;
    }

    /** एक बार पूछा जा चुका, और Android अब खिड़की नहीं दिखाएगा: केवल सेटिंग से चालू होगी */
    private boolean blocked(Perm p) {
        if (p.perms.length == 0 || !prefs.getBoolean("asked_" + p.key, false)) return false;
        return !ActivityCompat.shouldShowRequestPermissionRationale(this, p.perms[0]);
    }

    // ---------- रूप ----------

    private int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private GradientDrawable box(int fill, int stroke, float radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(radius));
        if (stroke != 0) g.setStroke(dp(1), stroke);
        return g;
    }

    private TextView text(CharSequence s, float sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setLineSpacing(0, 1.2f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button button(int label, boolean filled) {
        Button bt = new Button(this);
        bt.setText(label);
        bt.setAllCaps(false);
        bt.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        bt.setTypeface(Typeface.DEFAULT_BOLD);
        bt.setMinHeight(dp(52));
        bt.setMinimumHeight(dp(52));
        bt.setTextColor(filled ? Color.WHITE : ACCENT);
        bt.setBackground(box(filled ? ACCENT : CARD, filled ? 0 : ACCENT, 12));
        bt.setStateListAnimator(null);
        return bt;
    }

    private void buildUi() {
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        scroll.setFillViewport(true);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(18);
        root.setPadding(pad, pad, pad, pad);
        scroll.addView(root);

        // Android 15 में ऐप पूरी स्क्रीन तक फैलता है: ऊपर-नीचे की पट्टियों जितनी जगह छोड़ें
        ViewCompat.setOnApplyWindowInsetsListener(scroll, (v, insets) -> {
            Insets i = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        TextView brand = text(getString(R.string.app_name), 30, ACCENT, true);
        root.addView(brand);
        TextView h = text(getString(R.string.gate_title), 21, INK, true);
        h.setPadding(0, dp(6), 0, dp(4));
        root.addView(h);
        root.addView(text(getString(R.string.gate_sub), 15, INK2, false));

        cards = new LinearLayout(this);
        cards.setOrientation(LinearLayout.VERTICAL);
        cards.setPadding(0, dp(12), 0, dp(4));
        root.addView(cards);

        needNote = text(getString(R.string.gate_need_loc), 15, ACCENT, true);
        needNote.setPadding(0, dp(8), 0, dp(8));
        root.addView(needNote);
        root.addView(text(getString(R.string.gate_optional), 14, INK2, false));

        cont = button(R.string.btn_continue, true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(14);
        root.addView(cont, lp);
        cont.setOnClickListener(v -> {
            if (!granted(list[0])) return;
            prefs.edit().putBoolean("done", true).apply();
            openApp();
        });

        setContentView(scroll);
        render();
    }

    private void render() {
        cards.removeAllViews();
        for (int idx = 0; idx < list.length; idx++) {
            final Perm p = list[idx];
            LinearLayout c = new LinearLayout(this);
            c.setOrientation(LinearLayout.VERTICAL);
            c.setBackground(box(CARD, LINE, 14));
            int pd = dp(14);
            c.setPadding(pd, pd, pd, pd);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = dp(10);

            String title = getString(p.title) + (p.required ? "  " + getString(R.string.gate_required) : "");
            c.addView(text(title, 17, INK, true));
            TextView why = text(getString(p.why), 14, INK2, false);
            why.setPadding(0, dp(4), 0, dp(8));
            c.addView(why);

            boolean ok = granted(p);
            String st;
            int stColor;
            if (!applies(p)) { st = getString(R.string.st_na); stColor = INK2; }
            else if (ok) { st = "✓ " + getString(R.string.st_ok); stColor = OK; }
            else if (p.key.equals("bg") && !granted(list[0])) { st = getString(R.string.st_bg_first); stColor = INK2; }
            else if (blocked(p)) { st = getString(R.string.st_denied); stColor = ACCENT; }
            else { st = getString(R.string.st_no); stColor = ACCENT; }
            c.addView(text(st, 14, stColor, true));

            if (applies(p) && !ok && !(p.key.equals("bg") && !granted(list[0]))) {
                Button bt;
                if (p.key.equals("fsi")) {
                    bt = button(R.string.btn_special, false);
                    bt.setOnClickListener(v -> openFullScreenSettings());
                } else if (blocked(p)) {
                    bt = button(R.string.btn_settings, false);
                    bt.setOnClickListener(v -> openAppSettings());
                } else {
                    bt = button(R.string.btn_allow, true);
                    final int code = REQ_BASE + idx;
                    bt.setOnClickListener(v -> {
                        prefs.edit().putBoolean("asked_" + p.key, true).apply();
                        ActivityCompat.requestPermissions(this, p.perms, code);
                    });
                }
                LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                blp.topMargin = dp(10);
                c.addView(bt, blp);
            }
            cards.addView(c, lp);
        }
        boolean locOk = granted(list[0]);
        cont.setEnabled(locOk);
        cont.setAlpha(locOk ? 1f : 0.45f);
        needNote.setVisibility(locOk ? View.GONE : View.VISIBLE);
    }

    // ---------- काम ----------

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        render();
    }

    private void openAppSettings() {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null));
        startActivity(i);
    }

    private void openFullScreenSettings() {
        try {
            Intent i = new Intent("android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT", Uri.fromParts("package", getPackageName(), null));
            startActivity(i);
        } catch (Exception e) {
            openAppSettings(); // किसी फोन में यह पन्ना न हो, तो ऐप की सेटिंग
        }
    }

    private void openApp() {
        Intent i = new Intent(this, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(i);
        finish();
        overridePendingTransition(0, 0);
    }
}
