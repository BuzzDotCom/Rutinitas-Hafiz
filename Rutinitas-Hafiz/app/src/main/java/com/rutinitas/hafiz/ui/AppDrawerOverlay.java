package com.rutinitas.hafiz.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.text.Editable;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.BaseAdapter;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import com.rutinitas.hafiz.MainActivity;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Standalone native Android App Drawer overlay styled to match src/styles/modals-nav.css
 * (.app-launcher-item 3D lip + tactile press + anchored in-overlay context menu, NO AlertDialog).
 */
public final class AppDrawerOverlay extends FrameLayout {

    // Tokens synced verbatim from src/styles/tokens.css & modals-nav.css
    private static final int LIGHT_BG_PURE = 0xFFF5F7F3;
    private static final int LIGHT_BG_SURFACE = 0xFFFFFFFF;
    private static final int LIGHT_BG_SUBTLE = 0xFFEFF3EF;
    private static final int LIGHT_BG_PRESS = 0xFFDEE6E0;
    private static final int LIGHT_BORDER_HAIRLINE = 0xFFE3E9E3;
    private static final int LIGHT_BORDER_MID = 0xFFC9D4CA;
    private static final int LIGHT_BORDER_STRONG = 0xFF94A596;
    private static final int LIGHT_LIP_NEUTRAL = 0xFFB5C3B7;
    private static final int LIGHT_TEXT_PRIMARY = 0xFF17231D;
    private static final int LIGHT_TEXT_SECONDARY = 0xFF44574C;
    private static final int LIGHT_TEXT_MUTED = 0xFF6B7E72;
    private static final int LIGHT_ACCENT = 0xFF15745A;
    private static final int LIGHT_ACCENT_SOFT = 0xFFE8F4ED;
    private static final int LIGHT_ACCENT_BORDER = 0xFFCDE7D9;
    private static final int LIGHT_DANGER = 0xFFB42318;
    private static final int LIGHT_SCRIM = 0x6117231D;

    private static final int DARK_BG_PURE = 0xFF0F1612;
    private static final int DARK_BG_SURFACE = 0xFF17211B;
    private static final int DARK_BG_SUBTLE = 0xFF1D2A22;
    private static final int DARK_BG_PRESS = 0xFF2C3D32;
    private static final int DARK_BORDER_HAIRLINE = 0xFF26372D;
    private static final int DARK_BORDER_MID = 0xFF3A5142;
    private static final int DARK_BORDER_STRONG = 0xFF718A78;
    private static final int DARK_LIP_NEUTRAL = 0xFF3A5142;
    private static final int DARK_LIP_ACCENT = 0xFF3B936B;
    private static final int DARK_TEXT_PRIMARY = 0xFFEEF4EF;
    private static final int DARK_TEXT_SECONDARY = 0xFFC6D3C8;
    private static final int DARK_TEXT_MUTED = 0xFF95A899;
    private static final int DARK_ACCENT = 0xFF63C69A;
    private static final int DARK_ACCENT_SOFT = 0xFF1A3829;
    private static final int DARK_ACCENT_BORDER = 0xFF315B43;
    private static final int DARK_DANGER = 0xFFF97066;
    private static final int DARK_SCRIM = 0x9E000000;

    private static final class Entry {
        final String id;
        final String kind;
        final String label;
        final String labelLower;
        final String pkg;
        final String shortcutId;
        final long userSerial;
        final boolean isFavorite;

        Entry(String id, String kind, String label, String pkg, String shortcutId, long userSerial, boolean isFavorite) {
            this.id = id;
            this.kind = kind;
            this.label = label;
            this.labelLower = label.toLowerCase(Locale.ROOT);
            this.pkg = pkg;
            this.shortcutId = shortcutId;
            this.userSerial = userSerial;
            this.isFavorite = isFavorite;
        }

        boolean isShortcut() {
            return "shortcut".equals(this.kind);
        }
    }

    private final MainActivity host;
    private final LinearLayout card;
    private final TextView titleView;
    private final TextView closeBtn;
    private final EditText searchInput;
    private final ListView listView;
    private final TextView emptyView;
    private final EntryAdapter adapter;

    // Anchored in-overlay context menu (replaces ugly AlertDialog popup!)
    private final FrameLayout menuOverlay;
    private final LinearLayout menuModal;
    private final TextView menuTitle;
    private final View menuDivider;
    private final TextView menuPinBtn;
    private final TextView menuInfoBtn;
    private final TextView menuRemoveBtn;
    private Entry menuTargetEntry;

    private final Typeface fontMono;
    private final Typeface fontMonoBold;
    private final Typeface fontSans;
    private final Typeface fontSansSemiBold;

    private final List<Entry> allEntries = new ArrayList<>();
    private final List<Entry> filteredEntries = new ArrayList<>();
    private boolean isDark = false;
    private boolean isEn = false;
    private boolean hasSearchQuery = false;
    private int lastAppsVersion = -1;

    public AppDrawerOverlay(MainActivity activity) {
        super(activity);
        this.host = activity;
        this.fontMono = loadFont(activity, "fonts/JetBrainsMono-Regular.ttf", Typeface.MONOSPACE);
        this.fontMonoBold = loadFont(activity, "fonts/JetBrainsMono-Bold.ttf", Typeface.create(Typeface.MONOSPACE, Typeface.BOLD));
        this.fontSans = loadFont(activity, "fonts/Inter-Regular.otf", Typeface.SANS_SERIF);
        this.fontSansSemiBold = loadFont(activity, "fonts/Inter-SemiBold.otf", Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));

        setVisibility(View.GONE);
        setClickable(true);
        setFocusable(true);
        setOnClickListener(v -> hide());

        this.card = new LinearLayout(activity);
        this.card.setOrientation(LinearLayout.VERTICAL);
        this.card.setClickable(true);
        this.card.setClipChildren(true);
        this.card.setClipToPadding(true);
        int pad = dp(16);
        this.card.setPadding(pad, pad, pad, pad);

        LayoutParams cardLp = buildCompactCardLayoutParams();
        addView(this.card, cardLp);

        // Header row
        LinearLayout header = new LinearLayout(activity);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(0, 0, 0, dp(12));

        this.titleView = new TextView(activity);
        this.titleView.setTypeface(this.fontSansSemiBold);
        this.titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        header.addView(this.titleView, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f));

        this.closeBtn = new TextView(activity);
        this.closeBtn.setText("✕");
        this.closeBtn.setTypeface(this.fontSansSemiBold);
        this.closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        this.closeBtn.setGravity(Gravity.CENTER);
        this.closeBtn.setOnClickListener(v -> {
            triggerTap(false);
            hide();
        });
        header.addView(this.closeBtn, new LinearLayout.LayoutParams(dp(36), dp(36)));
        this.card.addView(header, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        // Search input (Enter / Go launches top match)
        this.searchInput = new EditText(activity);
        this.searchInput.setSingleLine(true);
        this.searchInput.setImeOptions(EditorInfo.IME_ACTION_GO);
        this.searchInput.setTypeface(this.fontMono);
        this.searchInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        this.searchInput.setPadding(dp(12), dp(10), dp(12), dp(10));
        this.searchInput.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                applyFilter(s == null ? "" : s.toString());
            }
            @Override public void afterTextChanged(Editable s) {}
        });
        this.searchInput.setOnEditorActionListener((v, actionId, event) -> {
            boolean isEnter = (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN);
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_SEARCH || actionId == EditorInfo.IME_ACTION_DONE || isEnter) {
                launchTopMatch();
                return true;
            }
            return false;
        });
        LinearLayout.LayoutParams searchLp = new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        searchLp.bottomMargin = dp(10);
        this.card.addView(this.searchInput, searchLp);

        // App list — kill default rectangular selector/ripple so NOTHING overflows rounded cards!
        this.adapter = new EntryAdapter();
        this.listView = new ListView(activity);
        this.listView.setAdapter(this.adapter);
        this.listView.setSelector(new ColorDrawable(Color.TRANSPARENT));
        this.listView.setCacheColorHint(Color.TRANSPARENT);
        this.listView.setDrawSelectorOnTop(false);
        this.listView.setDivider(null);
        this.listView.setDividerHeight(dp(7));
        this.listView.setClipToPadding(false);
        this.listView.setPadding(dp(1), dp(2), dp(1), dp(12));
        this.listView.setVerticalScrollBarEnabled(false);
        this.listView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        this.card.addView(this.listView, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f));

        this.emptyView = new TextView(activity);
        this.emptyView.setTypeface(this.fontMono);
        this.emptyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        this.emptyView.setGravity(Gravity.CENTER);
        this.emptyView.setPadding(dp(12), dp(24), dp(12), dp(24));
        this.emptyView.setVisibility(View.GONE);
        this.card.addView(this.emptyView, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        // Anchored context menu overlay (matches .app-launcher-menu-overlay + .app-launcher-menu-modal)
        this.menuOverlay = new FrameLayout(activity);
        this.menuOverlay.setVisibility(View.GONE);
        this.menuOverlay.setClickable(true);
        this.menuOverlay.setOnClickListener(v -> hideEntryMenu());

        this.menuModal = new LinearLayout(activity);
        this.menuModal.setOrientation(LinearLayout.VERTICAL);
        this.menuModal.setClickable(true);
        int mPad = dp(5);
        this.menuModal.setPadding(mPad, mPad, mPad, mPad);
        this.menuModal.setElevation(dp(8));

        this.menuTitle = new TextView(activity);
        this.menuTitle.setTypeface(this.fontMonoBold);
        this.menuTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        this.menuTitle.setSingleLine(true);
        this.menuTitle.setEllipsize(TextUtils.TruncateAt.END);
        this.menuTitle.setPadding(dp(10), dp(6), dp(10), dp(7));
        this.menuModal.addView(this.menuTitle, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        this.menuDivider = new View(activity);
        LinearLayout.LayoutParams divLp = new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(1));
        divLp.bottomMargin = dp(3);
        this.menuModal.addView(this.menuDivider, divLp);

        this.menuPinBtn = makeMenuRowButton(activity);
        this.menuInfoBtn = makeMenuRowButton(activity);
        this.menuRemoveBtn = makeMenuRowButton(activity);
        this.menuPinBtn.setOnClickListener(v -> {
            Entry e = this.menuTargetEntry;
            hideEntryMenu();
            if (e != null) {
                triggerTap(false);
                String favKey = e.isShortcut() ? e.id : e.pkg;
                this.host.toggleFavoriteApp(favKey);
                reloadEntries(true);
            }
        });
        this.menuInfoBtn.setOnClickListener(v -> {
            Entry e = this.menuTargetEntry;
            hideEntryMenu();
            if (e != null) {
                triggerTap(false);
                this.host.openAppInfo(e.pkg);
            }
        });
        this.menuRemoveBtn.setOnClickListener(v -> {
            Entry e = this.menuTargetEntry;
            hideEntryMenu();
            if (e != null) {
                triggerTap(false);
                if (e.isShortcut()) {
                    this.host.unpinShortcut(e.pkg, e.shortcutId, e.userSerial);
                } else {
                    this.host.uninstallApp(e.pkg);
                }
            }
        });

        this.menuModal.addView(this.menuPinBtn, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        this.menuModal.addView(this.menuInfoBtn, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        this.menuModal.addView(this.menuRemoveBtn, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        this.menuOverlay.addView(this.menuModal, new FrameLayout.LayoutParams(dp(208), LayoutParams.WRAP_CONTENT));
        addView(this.menuOverlay, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        applyLanguage(MainActivity.isEnglish(activity));
        applyTheme(activity.isDarkTheme);
    }

    @SuppressLint("ClickableViewAccessibility")
    private TextView makeMenuRowButton(Context ctx) {
        TextView tv = new TextView(ctx);
        tv.setTypeface(this.fontSansSemiBold);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        tv.setGravity(Gravity.CENTER_VERTICAL);
        tv.setMinHeight(dp(38));
        tv.setPadding(dp(10), dp(7), dp(10), dp(7));
        tv.setOnTouchListener((v, ev) -> {
            int action = ev.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                v.setBackground(rounded(this.isDark ? DARK_BG_PRESS : LIGHT_BG_PRESS, Color.TRANSPARENT, 0, 7));
            } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                v.setBackground(null);
            }
            return false;
        });
        return tv;
    }

    private void triggerTap(boolean isPrimary) {
        try {
            String mode = this.host.getCurrentTapFeedbackMode();
            this.host.triggerNativeTapFeedback(mode, isPrimary);
        } catch (Exception ignored) {
        }
    }

    private static Typeface loadFont(Context ctx, String assetPath, Typeface fallback) {
        try {
            return Typeface.createFromAsset(ctx.getAssets(), assetPath);
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private GradientDrawable rounded(int fillColor, int strokeColor, int strokeDp, int radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setCornerRadius(dp(radiusDp));
        if (strokeDp > 0) {
            d.setStroke(dp(strokeDp), strokeColor);
        }
        return d;
    }

    /**
     * Exact .app-launcher-item 3D bottom-lip card drawable with optional favorite left accent bar.
     */
    private android.graphics.drawable.Drawable buildLauncherRowBg(boolean pressed, boolean isTopMatch, boolean isFavorite) {
        int bgColor;
        int borderColor;
        int lipColor;
        if (isTopMatch) {
            bgColor = pressed
                    ? (this.isDark ? DARK_ACCENT_BORDER : LIGHT_ACCENT_BORDER)
                    : (this.isDark ? DARK_ACCENT_SOFT : LIGHT_ACCENT_SOFT);
            borderColor = this.isDark ? DARK_ACCENT : LIGHT_ACCENT;
            lipColor = this.isDark ? DARK_LIP_ACCENT : LIGHT_ACCENT;
        } else {
            bgColor = pressed
                    ? (this.isDark ? DARK_BG_PRESS : LIGHT_BG_PRESS)
                    : (this.isDark ? DARK_BG_SURFACE : LIGHT_BG_SURFACE);
            borderColor = pressed
                    ? (this.isDark ? DARK_BORDER_STRONG : LIGHT_BORDER_STRONG)
                    : (this.isDark ? DARK_BORDER_MID : LIGHT_BORDER_MID);
            lipColor = this.isDark ? DARK_LIP_NEUTRAL : LIGHT_LIP_NEUTRAL;
        }

        int rad = dp(12);
        GradientDrawable lip = new GradientDrawable();
        lip.setColor(pressed ? borderColor : lipColor);
        lip.setCornerRadius(rad);

        GradientDrawable face = new GradientDrawable();
        face.setColor(bgColor);
        face.setCornerRadius(rad);
        face.setStroke(dp(1), borderColor);

        // Check for exact pinned-app row (left green accent bar drawn INSIDE clipped rounded face — zero overflow!)
        if (isFavorite) {
            final int lipOffset = pressed ? dp(1) : dp(3);
            final float radius = dp(12);
            final int fill = bgColor;
            final int stroke = borderColor;
            final int lipCol = pressed ? borderColor : lipColor;
            final int accentCol = this.isDark ? DARK_ACCENT : LIGHT_ACCENT;
            final int strokePx = Math.max(1, dp(1));
            final int stripePx = dp(4);
            return new android.graphics.drawable.Drawable() {
                private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
                private final android.graphics.RectF rect = new android.graphics.RectF();
                private final android.graphics.Path clipPath = new android.graphics.Path();

                @Override
                public void draw(android.graphics.Canvas canvas) {
                    int w = getBounds().width();
                    int h = getBounds().height();
                    if (w <= 0 || h <= 0) return;

                    // Bottom 3D lip
                    rect.set(0, lipOffset, w, h);
                    p.setStyle(android.graphics.Paint.Style.FILL);
                    p.setColor(lipCol);
                    canvas.drawRoundRect(rect, radius, radius, p);

                    // Face rect
                    rect.set(0, 0, w, h - lipOffset);
                    clipPath.reset();
                    clipPath.addRoundRect(rect, radius, radius, android.graphics.Path.Direction.CW);
                    canvas.save();
                    canvas.clipPath(clipPath);
                    p.setColor(fill);
                    canvas.drawRect(rect, p);
                    // Green left strip perfectly aligned to rounded container!
                    p.setColor(accentCol);
                    canvas.drawRect(0, 0, stripePx, h - lipOffset, p);
                    canvas.restore();

                    // Outer border
                    float half = strokePx / 2f;
                    rect.set(half, half, w - half, h - lipOffset - half);
                    p.setStyle(android.graphics.Paint.Style.STROKE);
                    p.setStrokeWidth(strokePx);
                    p.setColor(stroke);
                    canvas.drawRoundRect(rect, radius, radius, p);
                }

                @Override public void setAlpha(int alpha) { p.setAlpha(alpha); }
                @Override public void setColorFilter(android.graphics.ColorFilter cf) { p.setColorFilter(cf); }
                @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }
            };
        }

        LayerDrawable layers = new LayerDrawable(new android.graphics.drawable.Drawable[]{lip, face});
        layers.setLayerInset(1, 0, 0, 0, pressed ? dp(1) : dp(3));
        return layers;
    }

    public boolean isShowing() {
        return getVisibility() == View.VISIBLE;
    }

    private LayoutParams buildCompactCardLayoutParams() {
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        int maxW = Math.min(dm.widthPixels - dp(32), dp(420));
        int maxH = Math.min(dp(580), Math.round(dm.heightPixels * 0.72f));
        LayoutParams lp = new LayoutParams(maxW, maxH);
        lp.gravity = Gravity.CENTER;
        return lp;
    }

    public void show() {
        hideEntryMenu();
        this.card.setLayoutParams(buildCompactCardLayoutParams());
        applyLanguage(MainActivity.isEnglish(this.host));
        applyTheme(this.host.isDarkTheme);
        this.searchInput.setText("");
        reloadEntries(true);
        setAlpha(0f);
        setVisibility(View.VISIBLE);
        this.card.setTranslationY(dp(18));
        this.card.setScaleX(0.97f);
        this.card.setScaleY(0.97f);
        bringToFront();
        animate().alpha(1f).setDuration(170).start();
        this.card.animate()
                .translationY(0f)
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(220)
                .setInterpolator(new DecelerateInterpolator(1.8f))
                .start();
        this.searchInput.requestFocus();
    }

    public void hide() {
        if (this.menuOverlay.getVisibility() == View.VISIBLE) {
            hideEntryMenu();
            return;
        }
        hideKeyboard();
        setVisibility(View.GONE);
    }

    public void refreshIfAppsUpdated() {
        if (!isShowing()) {
            return;
        }
        int ver = this.host.getInstalledAppsVersion();
        if (ver != this.lastAppsVersion) {
            reloadEntries(true);
        }
    }

    public void applyLanguage(boolean english) {
        this.isEn = english;
        this.titleView.setText(english ? "Apps" : "Aplikasi");
        this.searchInput.setHint(english ? "Search apps..." : "Cari aplikasi...");
        updateEmptyText(this.searchInput.getText() == null ? "" : this.searchInput.getText().toString());
    }

    public void applyTheme(boolean dark) {
        this.isDark = dark;
        setBackgroundColor(dark ? DARK_SCRIM : LIGHT_SCRIM);
        this.card.setBackground(rounded(
                dark ? DARK_BG_PURE : LIGHT_BG_PURE,
                dark ? DARK_BORDER_HAIRLINE : LIGHT_BORDER_HAIRLINE,
                1,
                18
        ));
        this.titleView.setTextColor(dark ? DARK_TEXT_PRIMARY : LIGHT_TEXT_PRIMARY);
        this.closeBtn.setTextColor(dark ? DARK_TEXT_SECONDARY : LIGHT_TEXT_SECONDARY);
        this.closeBtn.setBackground(rounded(
                dark ? DARK_BG_SURFACE : LIGHT_BG_SURFACE,
                dark ? DARK_BORDER_MID : LIGHT_BORDER_MID,
                1,
                10
        ));
        this.searchInput.setTextColor(dark ? DARK_TEXT_PRIMARY : LIGHT_TEXT_PRIMARY);
        this.searchInput.setHintTextColor(dark ? DARK_TEXT_MUTED : LIGHT_TEXT_MUTED);
        this.searchInput.setBackground(rounded(
                dark ? DARK_BG_SURFACE : LIGHT_BG_SURFACE,
                dark ? DARK_BORDER_MID : LIGHT_BORDER_MID,
                1,
                10
        ));
        this.emptyView.setTextColor(dark ? DARK_TEXT_MUTED : LIGHT_TEXT_MUTED);

        this.menuModal.setBackground(rounded(
                dark ? DARK_BG_SURFACE : LIGHT_BG_SURFACE,
                dark ? DARK_BORDER_MID : LIGHT_BORDER_MID,
                1,
                12
        ));
        this.menuTitle.setTextColor(dark ? DARK_TEXT_MUTED : LIGHT_TEXT_MUTED);
        this.menuDivider.setBackgroundColor(dark ? DARK_BORDER_HAIRLINE : LIGHT_BORDER_HAIRLINE);
        this.menuPinBtn.setTextColor(dark ? DARK_TEXT_PRIMARY : LIGHT_TEXT_PRIMARY);
        this.menuInfoBtn.setTextColor(dark ? DARK_TEXT_PRIMARY : LIGHT_TEXT_PRIMARY);
        this.menuRemoveBtn.setTextColor(dark ? DARK_DANGER : LIGHT_DANGER);
        this.adapter.notifyDataSetChanged();
    }

    private void reloadEntries(boolean force) {
        int ver = this.host.getInstalledAppsVersion();
        if (!force && ver == this.lastAppsVersion && !this.allEntries.isEmpty()) {
            return;
        }
        this.lastAppsVersion = ver;
        String appsJson = this.host.getInstalledAppsJson();
        Set<String> favs = parseFavoriteSet(this.host.getFavoriteAppsJson());

        this.allEntries.clear();
        if (appsJson != null && !appsJson.isEmpty()) {
            try {
                JSONArray arr = new JSONArray(appsJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.optJSONObject(i);
                    if (obj == null) continue;
                    String id = obj.optString("id", "");
                    String kind = obj.optString("kind", "app");
                    String pkg = obj.optString("pkg", "");
                    String label = obj.optString("label", pkg);
                    String shortcutId = obj.optString("shortcutId", "");
                    long serial = obj.optLong("userSerial", 0L);
                    String favKey = "shortcut".equals(kind) ? id : pkg;
                    boolean isFav = favs.contains(favKey) || favs.contains(id);
                    this.allEntries.add(new Entry(id, kind, label, pkg, shortcutId, serial, isFav));
                }
            } catch (Exception ignored) {
            }
        }
        Collections.sort(this.allEntries, (a, b) -> {
            if (a.isFavorite != b.isFavorite) {
                return a.isFavorite ? -1 : 1;
            }
            int cmp = a.labelLower.compareTo(b.labelLower);
            return cmp != 0 ? cmp : a.id.compareTo(b.id);
        });
        applyFilter(this.searchInput.getText() == null ? "" : this.searchInput.getText().toString());
    }

    private static Set<String> parseFavoriteSet(String favJson) {
        Set<String> out = new HashSet<>();
        if (favJson == null || favJson.isEmpty()) {
            return out;
        }
        try {
            JSONArray arr = new JSONArray(favJson);
            for (int i = 0; i < arr.length(); i++) {
                String v = arr.optString(i, "").trim();
                if (!v.isEmpty()) {
                    out.add(v);
                }
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private void applyFilter(String rawQuery) {
        String q = rawQuery == null ? "" : rawQuery.trim().toLowerCase(Locale.ROOT);
        this.hasSearchQuery = !q.isEmpty();
        this.filteredEntries.clear();
        for (Entry entry : this.allEntries) {
            // Search ONLY displayed label — never package name!
            if (q.isEmpty() || entry.labelLower.contains(q)) {
                this.filteredEntries.add(entry);
            }
        }
        this.adapter.notifyDataSetChanged();
        updateEmptyText(q);
    }

    private void updateEmptyText(String query) {
        boolean empty = this.filteredEntries.isEmpty();
        this.emptyView.setVisibility(empty ? View.VISIBLE : View.GONE);
        this.listView.setVisibility(empty ? View.GONE : View.VISIBLE);
        if (empty) {
            if (query == null || query.trim().isEmpty()) {
                this.emptyView.setText(this.isEn ? "No launchable apps found." : "Tidak ada aplikasi yang dapat dibuka.");
            } else {
                this.emptyView.setText(this.isEn ? "No matching apps." : "Tidak ada aplikasi yang cocok.");
            }
        }
    }

    private void launchTopMatch() {
        if (!this.filteredEntries.isEmpty()) {
            launchEntry(this.filteredEntries.get(0));
        }
    }

    private void launchEntry(Entry entry) {
        if (entry == null) {
            return;
        }
        hide();
        if (entry.isShortcut()) {
            this.host.launchShortcut(entry.pkg, entry.shortcutId, entry.userSerial);
        } else {
            this.host.launchApp(entry.pkg);
        }
    }

    private void showEntryMenu(Entry entry, View anchorView) {
        if (entry == null || anchorView == null) {
            return;
        }
        hideKeyboard();
        this.menuTargetEntry = entry;
        this.menuTitle.setText(entry.label);
        this.menuPinBtn.setText(entry.isFavorite
                ? (this.isEn ? "Unpin" : "Lepas Sematan")
                : (this.isEn ? "Pin to Top" : "Sematkan ke Atas"));
        this.menuInfoBtn.setText(this.isEn ? "App Info" : "Info Aplikasi");
        this.menuRemoveBtn.setText(entry.isShortcut()
                ? (this.isEn ? "Remove Shortcut" : "Hapus Pintasan")
                : (this.isEn ? "Uninstall" : "Copot Pemasangan"));

        int[] rootLoc = new int[2];
        int[] anchorLoc = new int[2];
        getLocationOnScreen(rootLoc);
        anchorView.getLocationOnScreen(anchorLoc);

        int relTop = anchorLoc[1] - rootLoc[1];
        int relRight = (anchorLoc[0] - rootLoc[0]) + anchorView.getWidth();
        int menuW = dp(208);
        int menuH = dp(164);

        int x = Math.max(dp(12), Math.min(getWidth() - menuW - dp(12), relRight - menuW - dp(8)));
        int y = relTop + anchorView.getHeight() - dp(4);
        if (y + menuH > getHeight() - dp(16)) {
            y = Math.max(dp(16), relTop - menuH + dp(4));
        }

        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) this.menuModal.getLayoutParams();
        lp.leftMargin = x;
        lp.topMargin = y;
        lp.gravity = Gravity.TOP | Gravity.LEFT;
        this.menuModal.setLayoutParams(lp);

        this.menuOverlay.setVisibility(View.VISIBLE);
        this.menuOverlay.bringToFront();
        this.menuModal.setAlpha(0f);
        this.menuModal.setScaleX(0.92f);
        this.menuModal.setScaleY(0.92f);
        this.menuModal.setPivotX(menuW - dp(12));
        this.menuModal.setPivotY(0f);
        this.menuModal.animate()
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(140)
                .setInterpolator(new DecelerateInterpolator(1.6f))
                .start();
    }

    private void hideEntryMenu() {
        this.menuTargetEntry = null;
        this.menuOverlay.setVisibility(View.GONE);
    }

    private void hideKeyboard() {
        try {
            InputMethodManager imm = (InputMethodManager) this.host.getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                imm.hideSoftInputFromWindow(this.searchInput.getWindowToken(), 0);
            }
        } catch (Exception ignored) {
        }
    }

    private final class EntryAdapter extends BaseAdapter {
        @Override public int getCount() { return filteredEntries.size(); }
        @Override public Object getItem(int position) { return filteredEntries.get(position); }
        @Override public long getItemId(int position) { return position; }

        @SuppressLint("ClickableViewAccessibility")
        @Override
        public View getView(int position, View convertView, ViewGroup parent) {
            LinearLayout row;
            TextView labelView;
            TextView badgeView;
            if (convertView instanceof LinearLayout) {
                row = (LinearLayout) convertView;
                labelView = (TextView) row.getChildAt(0);
                badgeView = (TextView) row.getChildAt(1);
            } else {
                row = new LinearLayout(host);
                row.setOrientation(LinearLayout.HORIZONTAL);
                row.setGravity(Gravity.CENTER_VERTICAL);
                row.setMinimumHeight(dp(46));
                row.setPadding(dp(14), dp(11), dp(14), dp(14));

                labelView = new TextView(host);
                labelView.setTypeface(fontMono);
                labelView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
                labelView.setSingleLine(true);
                labelView.setEllipsize(TextUtils.TruncateAt.END);
                row.addView(labelView, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f));

                badgeView = new TextView(host);
                badgeView.setTypeface(fontMonoBold);
                badgeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
                badgeView.setPadding(dp(7), dp(2), dp(7), dp(2));
                LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
                bLp.leftMargin = dp(8);
                row.addView(badgeView, bLp);
            }

            final Entry entry = filteredEntries.get(position);
            final boolean isTopMatch = hasSearchQuery && position == 0;
            final boolean isFav = entry.isFavorite;

            labelView.setText(entry.label);
            labelView.setTypeface(isTopMatch ? fontMonoBold : fontMono);
            labelView.setTextColor(isTopMatch
                    ? (isDark ? DARK_ACCENT : LIGHT_ACCENT)
                    : (isDark ? DARK_TEXT_PRIMARY : LIGHT_TEXT_PRIMARY));
            row.setScaleX(1f);
            row.setScaleY(1f);
            row.setTranslationY(0f);
            row.setBackground(buildLauncherRowBg(false, isTopMatch, isFav));

            row.setOnTouchListener((v, ev) -> {
                int act = ev.getActionMasked();
                if (act == MotionEvent.ACTION_DOWN) {
                    v.setBackground(buildLauncherRowBg(true, isTopMatch, isFav));
                    v.animate().translationY(dp(2)).scaleX(0.975f).scaleY(0.975f).setDuration(65).start();
                } else if (act == MotionEvent.ACTION_UP) {
                    v.postDelayed(() -> {
                        v.setBackground(buildLauncherRowBg(false, isTopMatch, isFav));
                        v.animate().translationY(0f).scaleX(1f).scaleY(1f).setDuration(170).start();
                    }, 80L);
                } else if (act == MotionEvent.ACTION_CANCEL) {
                    v.setBackground(buildLauncherRowBg(false, isTopMatch, isFav));
                    v.animate().translationY(0f).scaleX(1f).scaleY(1f).setDuration(170).start();
                }
                return false;
            });
            row.setOnClickListener(v -> {
                triggerTap(isTopMatch);
                launchEntry(entry);
            });
            row.setOnLongClickListener(v -> {
                triggerTap(true);
                v.setBackground(buildLauncherRowBg(false, isTopMatch, isFav));
                v.animate().translationY(0f).scaleX(1f).scaleY(1f).setDuration(120).start();
                showEntryMenu(entry, v);
                return true;
            });

            // No SEMAT / PINNED badge label — only shortcut badge for pinned shortcuts
            if (entry.isShortcut()) {
                badgeView.setVisibility(View.VISIBLE);
                badgeView.setText(isEn ? "SHORTCUT" : "PINTASAN");
                badgeView.setTextColor(isDark ? DARK_TEXT_SECONDARY : LIGHT_TEXT_SECONDARY);
                badgeView.setBackground(rounded(
                        isDark ? DARK_BG_SUBTLE : LIGHT_BG_SUBTLE,
                        isDark ? DARK_BORDER_HAIRLINE : LIGHT_BORDER_HAIRLINE,
                        1,
                        7
                ));
            } else {
                badgeView.setVisibility(View.GONE);
            }
            return row;
        }
    }
}
