package com.rutinitas.hafiz.backup;

import android.content.Context;
import android.os.Build;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Zero-dependency rotated atomic snapshot store backed by Android Auto Backup.
 * Files live under <filesDir>/rutinitas_backups/ while temp staging lives under
 * <filesDir>/rutinitas_backups_staging/ (same mount, excluded from backup rules).
 */
public final class NativeBackupManager {
    private static final String TAG = "RutinitasBackup";
    public static final String BACKUP_DIR_NAME = "rutinitas_backups";
    public static final String STAGING_DIR_NAME = "rutinitas_backups_staging";
    public static final String FILE_LATEST = "snapshot_latest.json";
    public static final String FILE_PREV = "snapshot_prev.json";
    public static final String FILE_DAILY = "snapshot_daily.json";
    public static final String FILE_PRE_RESET = "snapshot_pre_reset.json";
    public static final String FILE_RESET_MARKER = "reset_marker.json";

    public static final String ENVELOPE_FORMAT = "rutinitas_backup";
    public static final int ENVELOPE_VERSION = 1;
    public static final int SUPPORTED_SCHEMA_VERSION = 10;
    public static final int MAX_BACKUP_BYTES = 5 * 1024 * 1024;
    private static final long DAILY_INTERVAL_MS = 24L * 60L * 60L * 1000L;

    private final File backupDir;
    private final File stagingDir;
    private final String appVersion;
    private final Object ioLock = new Object();
    private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "rutinitas-backup");
        t.setDaemon(false);
        return t;
    });

    private volatile String lastError = "";
    private volatile String cachedLastSavedAt = "";
    private volatile String cachedLastFileUsed = "";
    private volatile long cachedLastSizeBytes = 0L;
    private volatile boolean cachedExists = false;

    public NativeBackupManager(Context context, String appVersion) {
        File filesDir = context.getApplicationContext().getFilesDir();
        this.backupDir = new File(filesDir, BACKUP_DIR_NAME);
        this.stagingDir = new File(filesDir, STAGING_DIR_NAME);
        this.appVersion = (appVersion == null || appVersion.trim().isEmpty()) ? "0" : appVersion.trim();
        ensureDirs();
        refreshCachedMetaQuick();
    }

    private void ensureDirs() {
        if (!this.backupDir.exists()) {
            this.backupDir.mkdirs();
        }
        if (!this.stagingDir.exists()) {
            this.stagingDir.mkdirs();
        }
    }

    private void refreshCachedMetaQuick() {
        synchronized (this.ioLock) {
            if (isResetMarkerActiveLocked()) {
                this.cachedExists = false;
                this.cachedLastFileUsed = "";
                this.cachedLastSavedAt = "";
                this.cachedLastSizeBytes = 0L;
                return;
            }
            String[] order = new String[]{FILE_LATEST, FILE_PREV, FILE_DAILY};
            for (String name : order) {
                File f = new File(this.backupDir, name);
                if (f.isFile() && f.length() > 0 && f.length() <= MAX_BACKUP_BYTES) {
                    try {
                        String raw = readFileUtf8(f);
                        JSONObject env = parseAndVerifyEnvelope(raw);
                        if (env != null) {
                            this.cachedExists = true;
                            this.cachedLastFileUsed = name;
                            this.cachedLastSizeBytes = f.length();
                            this.cachedLastSavedAt = env.optString("savedAt", "");
                            return;
                        }
                    } catch (Exception ignored) {
                    }
                }
            }
            this.cachedExists = false;
            this.cachedLastFileUsed = "";
            this.cachedLastSavedAt = "";
            this.cachedLastSizeBytes = 0L;
        }
    }

    private static String nowIsoUtc() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }

    private static long parseIsoUtcMs(String iso) {
        if (iso == null || iso.trim().isEmpty()) {
            return 0L;
        }
        String trimmed = iso.trim();
        String[] patterns = new String[]{
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                "yyyy-MM-dd'T'HH:mm:ss'Z'"
        };
        for (String pattern : patterns) {
            try {
                SimpleDateFormat sdf = new SimpleDateFormat(pattern, Locale.US);
                sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                Date d = sdf.parse(trimmed);
                if (d != null) {
                    return d.getTime();
                }
            } catch (ParseException ignored) {
            }
        }
        return 0L;
    }

    public static String sha256Hex(byte[] bytes) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(bytes);
            char[] hexChars = "0123456789abcdef".toCharArray();
            char[] out = new char[digest.length * 2];
            for (int i = 0; i < digest.length; i++) {
                int v = digest[i] & 0xFF;
                out[i * 2] = hexChars[v >>> 4];
                out[i * 2 + 1] = hexChars[v & 0x0F];
            }
            return new String(out);
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    /**
     * Extracts the exact raw JSON object substring for a top-level field (zero double-escaping).
     */
    public static String extractRawJsonObjectField(String json, String fieldName) {
        if (json == null || fieldName == null || fieldName.isEmpty()) {
            return null;
        }
        int len = json.length();
        int i = skipWs(json, 0, len);
        if (i >= len || json.charAt(i) != '{') {
            return null;
        }
        i += 1;
        while (i < len) {
            i = skipWs(json, i, len);
            if (i >= len || json.charAt(i) == '}' || json.charAt(i) != '"') {
                return null;
            }
            int keyEnd = findStringEnd(json, i, len);
            if (keyEnd < 0) {
                return null;
            }
            String key = json.substring(i + 1, keyEnd);
            i = skipWs(json, keyEnd + 1, len);
            if (i >= len || json.charAt(i) != ':') {
                return null;
            }
            i = skipWs(json, i + 1, len);
            if (i >= len) {
                return null;
            }
            int valEnd = findJsonValueEnd(json, i, len);
            if (valEnd < 0) {
                return null;
            }
            if (fieldName.equals(key)) {
                return json.charAt(i) == '{' ? json.substring(i, valEnd) : null;
            }
            i = skipWs(json, valEnd, len);
            if (i < len && json.charAt(i) == ',') {
                i += 1;
            } else {
                break;
            }
        }
        return null;
    }

    private static int skipWs(String s, int i, int len) {
        while (i < len) {
            char c = s.charAt(i);
            if (c != ' ' && c != '\n' && c != '\r' && c != '\t') {
                break;
            }
            i += 1;
        }
        return i;
    }

    private static int findStringEnd(String s, int quoteIdx, int len) {
        int i = quoteIdx + 1;
        while (i < len) {
            char c = s.charAt(i);
            if (c == '\\') {
                i += 2;
                continue;
            }
            if (c == '"') {
                return i;
            }
            i += 1;
        }
        return -1;
    }

    private static int findJsonValueEnd(String s, int start, int len) {
        char c = s.charAt(start);
        if (c == '"') {
            int end = findStringEnd(s, start, len);
            return end < 0 ? -1 : end + 1;
        }
        if (c == '{' || c == '[') {
            int depth = 0;
            boolean inStr = false;
            for (int i = start; i < len; i++) {
                char ch = s.charAt(i);
                if (inStr) {
                    if (ch == '\\') {
                        i += 1;
                    } else if (ch == '"') {
                        inStr = false;
                    }
                    continue;
                }
                if (ch == '"') {
                    inStr = true;
                } else if (ch == '{' || ch == '[') {
                    depth += 1;
                } else if (ch == '}' || ch == ']') {
                    depth -= 1;
                    if (depth == 0) {
                        return i + 1;
                    }
                }
            }
            return -1;
        }
        int i = start;
        while (i < len) {
            char ch = s.charAt(i);
            if (ch == ',' || ch == '}' || ch == ']' || ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t') {
                break;
            }
            i += 1;
        }
        return i > start ? i : -1;
    }

    private static byte[] readFileBytes(File file) throws IOException {
        if (!file.isFile()) {
            return null;
        }
        long len = file.length();
        if (len <= 0 || len > MAX_BACKUP_BYTES) {
            return null;
        }
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream((int) len)) {
            byte[] buf = new byte[8192];
            int n;
            int total = 0;
            while ((n = fis.read(buf)) >= 0) {
                total += n;
                if (total > MAX_BACKUP_BYTES) {
                    throw new IOException("Backup exceeds max size");
                }
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        }
    }

    private static String readFileUtf8(File file) throws IOException {
        byte[] bytes = readFileBytes(file);
        if (bytes == null) {
            throw new IOException("Invalid backup file: " + file.getName());
        }
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private void writeAtomic(File target, byte[] bytes) throws IOException {
        if (bytes == null || bytes.length == 0) {
            throw new IOException("Refusing to write empty backup");
        }
        if (bytes.length > MAX_BACKUP_BYTES) {
            throw new IOException("Backup exceeds 5 MB limit");
        }
        ensureDirs();
        File tmp = new File(this.stagingDir, target.getName() + "." + Thread.currentThread().getId() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(bytes);
            fos.flush();
            fos.getFD().sync();
        }
        if (!tmp.isFile() || tmp.length() != bytes.length) {
            tmp.delete();
            throw new IOException("Temp backup write verification failed");
        }
        boolean moved = false;
        if (Build.VERSION.SDK_INT >= 26) {
            moved = tryNioMove(tmp, target);
        }
        if (!moved) {
            if (target.exists()) {
                File oldCopy = new File(this.stagingDir, target.getName() + ".bak");
                if (oldCopy.exists()) {
                    oldCopy.delete();
                }
                if (target.renameTo(oldCopy)) {
                    if (tmp.renameTo(target)) {
                        oldCopy.delete();
                        moved = true;
                    } else {
                        oldCopy.renameTo(target);
                    }
                }
            } else {
                moved = tmp.renameTo(target);
            }
        }
        if (!moved) {
            tmp.delete();
            throw new IOException("Atomic move failed for " + target.getName());
        }
    }

    private static boolean tryNioMove(File tmp, File target) {
        if (Build.VERSION.SDK_INT < 26) {
            return false;
        }
        try {
            Files.move(tmp.toPath(), target.toPath(),
                    StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            return true;
        } catch (AtomicMoveNotSupportedException ignored) {
            try {
                Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING);
                return true;
            } catch (Exception ignored2) {
                return false;
            }
        } catch (Exception ignored) {
            return false;
        }
    }

    private void copyFileAtomic(File src, File dst) throws IOException {
        byte[] bytes = readFileBytes(src);
        if (bytes != null && bytes.length > 0) {
            writeAtomic(dst, bytes);
        }
    }

    private static boolean isValidAppStateShape(JSONObject appState) {
        if (appState == null) {
            return false;
        }
        if (appState.optInt("schemaVersion", -1) != SUPPORTED_SCHEMA_VERSION) {
            return false;
        }
        return appState.has("targetRange")
                && appState.has("routineProfiles")
                && appState.has("customRoutines");
    }

    private static boolean hasMeaningfulUserData(JSONObject appState) {
        if (appState == null) {
            return false;
        }
        if (appState.optBoolean("languageSelected", false) || appState.optInt("phaseDay", 1) > 1) {
            return true;
        }
        JSONArray mem = appState.optJSONArray("memorizedUnits");
        if (mem != null && mem.length() > 0) {
            return true;
        }
        JSONArray prior = appState.optJSONArray("priorJuzList");
        if (prior != null && prior.length() > 0) {
            return true;
        }
        JSONObject logs = appState.optJSONObject("ibadahLogs");
        return logs != null && logs.length() > 0;
    }

    private static JSONObject parseAndVerifyEnvelope(String raw) {
        if (raw == null || raw.isEmpty()) {
            return null;
        }
        try {
            JSONObject env = new JSONObject(raw);
            if (!ENVELOPE_FORMAT.equals(env.optString("format", ""))
                    || env.optInt("envelopeVersion", -1) != ENVELOPE_VERSION
                    || env.optInt("schemaVersion", -1) != SUPPORTED_SCHEMA_VERSION) {
                return null;
            }
            String expectedSha = env.optString("sha256", "").trim().toLowerCase(Locale.ROOT);
            if (expectedSha.length() != 64) {
                return null;
            }
            String rawStores = extractRawJsonObjectField(raw, "stores");
            if (rawStores == null || rawStores.isEmpty()) {
                return null;
            }
            String actualSha = sha256Hex(rawStores.getBytes(StandardCharsets.UTF_8));
            if (!expectedSha.equals(actualSha)) {
                Log.w(TAG, "Backup SHA-256 mismatch");
                return null;
            }
            JSONObject stores = env.optJSONObject("stores");
            JSONObject appState = stores != null ? stores.optJSONObject("appState") : null;
            return isValidAppStateShape(appState) ? env : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    private boolean isResetMarkerActiveLocked() {
        File marker = new File(this.backupDir, FILE_RESET_MARKER);
        if (!marker.isFile()) {
            return false;
        }
        try {
            JSONObject obj = new JSONObject(readFileUtf8(marker));
            return obj.optBoolean("active", false);
        } catch (Exception ignored) {
            return false;
        }
    }

    private void clearResetMarkerLocked() {
        File marker = new File(this.backupDir, FILE_RESET_MARKER);
        if (marker.exists()) {
            marker.delete();
        }
    }

    private boolean isDegradedOverwriteLocked(JSONObject incomingAppState) {
        File latest = new File(this.backupDir, FILE_LATEST);
        if (!latest.isFile() || isResetMarkerActiveLocked()) {
            return false;
        }
        try {
            JSONObject existingEnv = parseAndVerifyEnvelope(readFileUtf8(latest));
            if (existingEnv == null) {
                return false;
            }
            JSONObject existingStores = existingEnv.optJSONObject("stores");
            JSONObject existingState = existingStores != null ? existingStores.optJSONObject("appState") : null;
            if (!hasMeaningfulUserData(existingState)) {
                return false;
            }
            if (!hasMeaningfulUserData(incomingAppState) && incomingAppState.optLong("updatedAt", 0L) <= 0L) {
                return true;
            }
            JSONArray existingMem = existingState.optJSONArray("memorizedUnits");
            JSONArray incomingMem = incomingAppState.optJSONArray("memorizedUnits");
            if (existingMem != null && existingMem.length() >= 3
                    && (incomingMem == null || incomingMem.length() == 0)
                    && incomingAppState.optLong("updatedAt", 0L) <= existingState.optLong("updatedAt", 0L)) {
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    public String saveSnapshotAsync(String storesJson, String savedAtIso) {
        if (storesJson == null || storesJson.trim().isEmpty()) {
            this.lastError = "rejected:empty";
            return "rejected:empty";
        }
        final String rawStores = storesJson.trim();
        final byte[] storesBytes = rawStores.getBytes(StandardCharsets.UTF_8);
        if (storesBytes.length > MAX_BACKUP_BYTES - 1024) {
            this.lastError = "rejected:too_large";
            return "rejected:too_large";
        }
        final JSONObject appState;
        try {
            appState = new JSONObject(rawStores).optJSONObject("appState");
        } catch (Exception e) {
            this.lastError = "rejected:invalid_json";
            return "rejected:invalid_json";
        }
        if (!isValidAppStateShape(appState)) {
            this.lastError = "rejected:schema";
            return "rejected:schema";
        }
        final String safeSavedAt = (savedAtIso == null || savedAtIso.trim().isEmpty()) ? nowIsoUtc() : savedAtIso.trim();
        final String sha256 = sha256Hex(storesBytes);
        final String envelope = "{\"format\":" + JSONObject.quote(ENVELOPE_FORMAT)
                + ",\"envelopeVersion\":" + ENVELOPE_VERSION
                + ",\"schemaVersion\":" + SUPPORTED_SCHEMA_VERSION
                + ",\"appVersion\":" + JSONObject.quote(this.appVersion)
                + ",\"savedAt\":" + JSONObject.quote(safeSavedAt)
                + ",\"sha256\":" + JSONObject.quote(sha256)
                + ",\"stores\":" + rawStores + "}";
        final byte[] envelopeBytes = envelope.getBytes(StandardCharsets.UTF_8);
        if (envelopeBytes.length > MAX_BACKUP_BYTES) {
            this.lastError = "rejected:too_large";
            return "rejected:too_large";
        }
        try {
            this.executor.execute(() -> writeSnapshotTask(appState, safeSavedAt, envelopeBytes));
            return "queued";
        } catch (Exception e) {
            this.lastError = "error:executor";
            return "rejected:executor";
        }
    }

    private void writeSnapshotTask(JSONObject appState, String safeSavedAt, byte[] envelopeBytes) {
        synchronized (this.ioLock) {
            try {
                if (isDegradedOverwriteLocked(appState)) {
                    this.lastError = "rejected:degraded_state";
                    Log.w(TAG, "Backup rejected: degraded overwrite guard");
                    return;
                }
                File latest = new File(this.backupDir, FILE_LATEST);
                File prev = new File(this.backupDir, FILE_PREV);
                File daily = new File(this.backupDir, FILE_DAILY);
                if (latest.isFile() && !isResetMarkerActiveLocked()) {
                    try {
                        if (parseAndVerifyEnvelope(readFileUtf8(latest)) != null) {
                            copyFileAtomic(latest, prev);
                        }
                    } catch (Exception ignored) {
                    }
                }
                writeAtomic(latest, envelopeBytes);
                clearResetMarkerLocked();
                long nowMs = System.currentTimeMillis();
                boolean shouldUpdateDaily = !daily.isFile();
                if (!shouldUpdateDaily) {
                    try {
                        JSONObject dailyEnv = parseAndVerifyEnvelope(readFileUtf8(daily));
                        long dailyMs = dailyEnv != null ? parseIsoUtcMs(dailyEnv.optString("savedAt", "")) : 0L;
                        if (dailyMs <= 0L || (nowMs - dailyMs) >= DAILY_INTERVAL_MS) {
                            shouldUpdateDaily = true;
                        }
                    } catch (Exception ignored) {
                        shouldUpdateDaily = true;
                    }
                }
                if (shouldUpdateDaily) {
                    writeAtomic(daily, envelopeBytes);
                }
                this.lastError = "";
                this.cachedExists = true;
                this.cachedLastFileUsed = FILE_LATEST;
                this.cachedLastSavedAt = safeSavedAt;
                this.cachedLastSizeBytes = envelopeBytes.length;
            } catch (Exception e) {
                this.lastError = "error:" + e.getMessage();
                Log.e(TAG, "Failed saving native snapshot", e);
            }
        }
    }

    public String loadBestSnapshot() {
        synchronized (this.ioLock) {
            if (isResetMarkerActiveLocked()) {
                return "";
            }
            String[] order = new String[]{FILE_LATEST, FILE_PREV, FILE_DAILY};
            for (String name : order) {
                File f = new File(this.backupDir, name);
                if (!f.isFile()) {
                    continue;
                }
                try {
                    String raw = readFileUtf8(f);
                    JSONObject env = parseAndVerifyEnvelope(raw);
                    if (env != null) {
                        this.cachedExists = true;
                        this.cachedLastFileUsed = name;
                        this.cachedLastSavedAt = env.optString("savedAt", "");
                        this.cachedLastSizeBytes = f.length();
                        return raw;
                    }
                } catch (Exception e) {
                    Log.w(TAG, "Skipping invalid backup " + name, e);
                }
            }
            return "";
        }
    }

    public String getMetadataJson() {
        synchronized (this.ioLock) {
            try {
                JSONObject meta = new JSONObject();
                meta.put("exists", this.cachedExists);
                meta.put("fileUsed", this.cachedLastFileUsed);
                meta.put("savedAt", this.cachedLastSavedAt);
                meta.put("envelopeVersion", ENVELOPE_VERSION);
                meta.put("schemaVersion", SUPPORTED_SCHEMA_VERSION);
                meta.put("appVersion", this.appVersion);
                meta.put("sizeBytes", this.cachedLastSizeBytes);
                meta.put("resetActive", isResetMarkerActiveLocked());
                meta.put("lastError", this.lastError);
                return meta.toString();
            } catch (Exception ignored) {
                return "{\"exists\":false}";
            }
        }
    }

    private String archiveLatestInternal(boolean markResetActive) {
        synchronized (this.ioLock) {
            try {
                File latest = new File(this.backupDir, FILE_LATEST);
                File preReset = new File(this.backupDir, FILE_PRE_RESET);
                boolean archived = false;
                if (latest.isFile()) {
                    String raw = readFileUtf8(latest);
                    if (parseAndVerifyEnvelope(raw) != null) {
                        copyFileAtomic(latest, preReset);
                        archived = true;
                    }
                }
                if (markResetActive) {
                    JSONObject marker = new JSONObject();
                    marker.put("active", true);
                    marker.put("resetAt", nowIsoUtc());
                    writeAtomic(new File(this.backupDir, FILE_RESET_MARKER),
                            marker.toString().getBytes(StandardCharsets.UTF_8));
                    this.cachedExists = false;
                    this.cachedLastFileUsed = "";
                    this.cachedLastSavedAt = "";
                    this.cachedLastSizeBytes = 0L;
                }
                return archived ? "ok" : "empty";
            } catch (Exception e) {
                this.lastError = "error:archive";
                Log.e(TAG, "Failed archiving snapshot", e);
                return "error";
            }
        }
    }

    public String archiveBeforeReset() {
        return archiveLatestInternal(true);
    }

    public String archiveSnapshotForImport() {
        return archiveLatestInternal(false);
    }

    public void shutdownGracefully() {
        this.executor.shutdown();
        try {
            if (!this.executor.awaitTermination(1500L, TimeUnit.MILLISECONDS)) {
                this.executor.shutdownNow();
            }
        } catch (InterruptedException ignored) {
            this.executor.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }
}
