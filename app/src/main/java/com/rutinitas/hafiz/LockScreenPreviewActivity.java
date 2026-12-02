package com.rutinitas.hafiz;

import android.app.Activity;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import com.rutinitas.hafiz.R;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class LockScreenPreviewActivity extends Activity {
    public static final /* synthetic */ int a = 0;

    public final int a(int i) {
        return Math.round(i * getResources().getDisplayMetrics().density);
    }

    public final String b(String str, String str2, int i) {
        String stringExtra = getIntent() == null ? null : getIntent().getStringExtra(str);
        if (TextUtils.isEmpty(stringExtra)) {
            return str2;
        }
        String strTrim = stringExtra.trim();
        if (strTrim.length() <= i) {
            return strTrim;
        }
        return strTrim.substring(0, i).trim() + "…";
    }

    @Override // android.app.Activity
    public final void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        boolean lockEnabled = getSharedPreferences("routine_surfaces", 0).getBoolean("lockscreen_enabled", true);
        int i = Build.VERSION.SDK_INT;
        if (i >= 27) {
            setShowWhenLocked(lockEnabled);
            setTurnScreenOn(lockEnabled);
        } else if (lockEnabled) {
            getWindow().addFlags(2621440);
        } else {
            getWindow().clearFlags(2621440);
        }
        Window window = getWindow();
        window.setStatusBarColor(-15592682);
        window.setNavigationBarColor(-15592682);
        if (i >= 28) {
            window.getAttributes().layoutInDisplayCutoutMode = 2;
        }
        View decorView = window.getDecorView();
        final byte b = 0;
        decorView.setSystemUiVisibility(0);
        FrameLayout frameLayout = new FrameLayout(this);
        frameLayout.setBackgroundColor(-15592682);
        frameLayout.setOnClickListener(new View.OnClickListener() { // from class: m
            @Override // android.view.View.OnClickListener
            public final void onClick(View view) {
                LockScreenPreviewActivity.this.finish();
            }
        });
        final ScrollView scrollView = new ScrollView(this);
        scrollView.setFillViewport(true);
        scrollView.setClipToPadding(false);
        scrollView.setPadding(a(20), a(24), a(20), a(24));
        scrollView.setOverScrollMode(2);
        ViewGroup.LayoutParams layoutParams = new FrameLayout.LayoutParams(-1, -1);
        frameLayout.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() { // from class: n
            @Override // android.view.View.OnApplyWindowInsetsListener
            public final WindowInsets onApplyWindowInsets(View view, WindowInsets windowInsets) {
                int i2 = LockScreenPreviewActivity.a;
                LockScreenPreviewActivity lockScreenPreviewActivity = LockScreenPreviewActivity.this;
                scrollView.setPadding(windowInsets.getSystemWindowInsetLeft() + lockScreenPreviewActivity.a(20), windowInsets.getSystemWindowInsetTop() + lockScreenPreviewActivity.a(24), windowInsets.getSystemWindowInsetRight() + lockScreenPreviewActivity.a(20), windowInsets.getSystemWindowInsetBottom() + lockScreenPreviewActivity.a(24));
                return windowInsets;
            }
        });
        LinearLayout linearLayout = new LinearLayout(this);
        linearLayout.setOrientation(1);
        linearLayout.setPadding(a(22), a(22), a(22), a(20));
        int iA = a(24);
        int iA2 = a(1);
        GradientDrawable gradientDrawable = new GradientDrawable();
        gradientDrawable.setColor(-14671578);
        gradientDrawable.setCornerRadius(iA);
        if (iA2 > 0) {
            gradientDrawable.setStroke(iA2, -12763322);
        }
        linearLayout.setBackground(gradientDrawable);
        linearLayout.setClickable(true);
        linearLayout.setFocusable(true);
        linearLayout.setOnClickListener(view -> {});
        LinearLayout linearLayout2 = new LinearLayout(this);
        linearLayout2.setGravity(16);
        linearLayout2.setOrientation(0);
        ImageView imageView = new ImageView(this);
        imageView.setImageResource(R.mipmap.ic_launcher);
        imageView.setContentDescription(getString(R.string.app_name));
        linearLayout2.addView(imageView, new LinearLayout.LayoutParams(a(36), a(36)));
        TextView textView = new TextView(this);
        textView.setText("PRATINJAU  ·  TANPA MEMBUKA APLIKASI");
        textView.setTextColor(-5131074);
        textView.setTextSize(11.0f);
        Typeface typeface = Typeface.DEFAULT;
        textView.setTypeface(typeface, 1);
        textView.setLetterSpacing(0.06f);
        textView.setMaxLines(2);
        TextUtils.TruncateAt truncateAt = TextUtils.TruncateAt.END;
        textView.setEllipsize(truncateAt);
        LinearLayout.LayoutParams layoutParams2 = new LinearLayout.LayoutParams(0, -2, 1.0f);
        layoutParams2.leftMargin = a(12);
        linearLayout2.addView(textView, layoutParams2);
        linearLayout.addView(linearLayout2);
        TextView textView2 = new TextView(this);
        textView2.setText(b("com.rutinitas.hafiz.extra.LOCKSCREEN_TITLE", getString(R.string.app_name), 120));
        textView2.setTextColor(-855049);
        textView2.setTextSize(21.0f);
        textView2.setTypeface(typeface, 1);
        textView2.setLineSpacing(a(2), 1.0f);
        textView2.setMaxLines(3);
        textView2.setEllipsize(truncateAt);
        LinearLayout.LayoutParams layoutParams3 = new LinearLayout.LayoutParams(-1, -2);
        layoutParams3.topMargin = a(22);
        linearLayout.addView(textView2, layoutParams3);
        TextView textView3 = new TextView(this);
        textView3.setText(b("com.rutinitas.hafiz.extra.LOCKSCREEN_TEXT", "Lihat target rutinitas hari ini.", 240));
        textView3.setTextColor(-5131074);
        textView3.setTextSize(16.0f);
        textView3.setLineSpacing(a(4), 1.0f);
        textView3.setMaxLines(5);
        textView3.setEllipsize(truncateAt);
        LinearLayout.LayoutParams layoutParams4 = new LinearLayout.LayoutParams(-1, -2);
        layoutParams4.topMargin = a(8);
        linearLayout.addView(textView3, layoutParams4);
        TextView textView4 = new TextView(this);
        textView4.setText("Tutup pratinjau");
        textView4.setTextColor(-1);
        textView4.setTextSize(14.0f);
        textView4.setTypeface(typeface, 1);
        textView4.setGravity(17);
        textView4.setMinHeight(a(48));
        textView4.setPadding(a(18), a(10), a(18), a(10));
        int iA3 = a(16);
        GradientDrawable gradientDrawable2 = new GradientDrawable();
        gradientDrawable2.setColor(-11898891);
        gradientDrawable2.setCornerRadius(iA3);
        textView4.setBackground(gradientDrawable2);
        textView4.setClickable(true);
        textView4.setFocusable(true);
        textView4.setOnClickListener(new View.OnClickListener() { // from class: m
            @Override // android.view.View.OnClickListener
            public final void onClick(View view) {
                LockScreenPreviewActivity.this.finish();
            }
        });
        LinearLayout.LayoutParams layoutParams5 = new LinearLayout.LayoutParams(-1, -2);
        layoutParams5.topMargin = a(22);
        linearLayout.addView(textView4, layoutParams5);
        scrollView.addView(linearLayout, new FrameLayout.LayoutParams(-1, -2, 17));
        frameLayout.addView(scrollView, layoutParams);
        setContentView(frameLayout);
    }
}
