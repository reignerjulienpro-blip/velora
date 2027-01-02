package app.velora.player;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.Base64;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.AdapterView;
import android.widget.BaseAdapter;
import android.widget.FrameLayout;
import android.widget.ListView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class PlayerActivity extends Activity {
    private ExoPlayer player;
    private PlayerView view;
    private boolean live;
    private static final String[] FORMATS = {"Original", "Zoom (sans bandes noires)", "Étiré plein écran", "Forcer 16:9", "Forcer 4:3"};
    private int format = 0;
    private boolean audioChosen;
    private boolean controlsVisible;
    private int menuKey;
    private int retries;
    private ListView channels;
    private ChannelAdapter adapter;
    private int currentChannel = -1;
    private int previousChannel = -1;
    private String typed = "";
    private final Map<String, String> nowPlaying = new HashMap<>();
    private final Map<String, Long> askedAt = new HashMap<>();
    private final ExecutorService guidePool = Executors.newFixedThreadPool(2);
    private final Runnable loadVisible = this::loadVisibleGuides;
    private TextView banner;
    private final Map<String, String> epgUrls = new HashMap<>();
    private final ExecutorService pool = Executors.newSingleThreadExecutor();
    private final Runnable hideBanner = () -> banner.setVisibility(View.GONE);
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable jump = () -> {
        int number = typed.isEmpty() ? 0 : Integer.parseInt(typed);
        typed = "";
        if (player != null && number >= 1 && number <= player.getMediaItemCount()) {
            zap(number - 1);
            showBanner(5000);
        } else if (banner != null) {
            banner.setVisibility(View.GONE);
        }
    };
    private final Runnable autosave = new Runnable() {
        @Override
        public void run() {
            saveCurrent();
            handler.postDelayed(this, 10000);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        view = new PlayerView(this);
        view.setBackgroundColor(0xFF000000);
        view.setShowSubtitleButton(false);
        view.setControllerVisibilityListener(
                (PlayerView.ControllerVisibilityListener) visibility -> {
                    controlsVisible = visibility == View.VISIBLE;
                    // le titre du film accompagne les commandes de lecture
                    if (!live && player != null && banner != null) {
                        if (controlsVisible) showBanner(0);
                        else banner.setVisibility(View.GONE);
                    }
                });
        banner = new TextView(this);
        banner.setTextColor(0xFFFFFFFF);
        banner.setTextSize(18);
        banner.setLineSpacing(0, 1.2f);
        banner.setBackgroundColor(0xD90B0C12);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        banner.setPadding(pad * 2, pad, pad * 2, pad);
        banner.setVisibility(View.GONE);
        FrameLayout root = new FrameLayout(this);
        root.addView(view);
        root.addView(banner, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP));
        channels = new ListView(this);
        channels.setBackgroundColor(0xE60B0C12);
        channels.setSelector(new ColorDrawable(0x998B6CFF));
        channels.setDrawSelectorOnTop(true);
        channels.setVisibility(View.GONE);
        int width = (int) (getResources().getDisplayMetrics().widthPixels * 0.42f);
        root.addView(channels, new FrameLayout.LayoutParams(width, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.LEFT));
        setContentView(root);

        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent("Velora/1.0")
                .setAllowCrossProtocolRedirects(true);
        String raw = getIntent().getStringExtra("payload");
        boolean isLive = raw != null && raw.contains("\"live\":true");
        // films et séries : jusqu'à 10 minutes d'avance, dans la limite de 40 % de la mémoire de l'appli
        int bufferBytes = (int) Math.min(Runtime.getRuntime().maxMemory() * 2 / 5, 320L * 1024 * 1024);
        DefaultLoadControl buffer = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(isLive ? 30000 : 180000, isLive ? 90000 : 600000, 2500, 10000)
                .setTargetBufferBytes(bufferBytes)
                .setPrioritizeTimeOverSizeThresholds(false)
                .build();

        player = new ExoPlayer.Builder(this,
                new DefaultRenderersFactory(this).setEnableDecoderFallback(true))
                .setMediaSourceFactory(new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this, http)))
                .setLoadControl(buffer)
                .setSeekBackIncrementMs(10000)
                .setSeekForwardIncrementMs(30000)
                .build();
        view.setPlayer(player);
        adapter = new ChannelAdapter();
        channels.setAdapter(adapter);
        channels.setOnItemClickListener((parent, row, position, id) -> {
            closeChannels();
            zap(position);
        });
        channels.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View row, int position, long id) {
                handler.removeCallbacks(loadVisible);
                handler.postDelayed(loadVisible, 400);
            }

            @Override
            public void onNothingSelected(AdapterView<?> parent) {
            }
        });
        // par défaut : audio français, sous-titres désactivés, format d'origine
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setPreferredAudioLanguage("fr")
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .build());

        try {
            JSONObject payload = new JSONObject(getIntent().getStringExtra("payload"));
            live = payload.getBoolean("live");
            JSONArray queue = payload.getJSONArray("queue");
            List<MediaItem> items = new ArrayList<>();
            for (int i = 0; i < queue.length(); i++) {
                JSONObject q = queue.getJSONObject(i);
                epgUrls.put(q.getString("key"), q.optString("epg"));
                items.add(new MediaItem.Builder()
                        .setMediaId(q.getString("key"))
                        .setUri(q.getString("url"))
                        .setMediaMetadata(new MediaMetadata.Builder().setTitle(q.getString("title")).build())
                        .build());
            }
            if (live) ((FrameLayout.LayoutParams) banner.getLayoutParams()).gravity = Gravity.BOTTOM;
            player.setMediaItems(items, payload.getInt("index"), payload.getLong("position"));
        } catch (JSONException e) {
            finish();
            return;
        }

        player.addListener(new Player.Listener() {
            @Override
            public void onMediaItemTransition(MediaItem item, int reason) {
                showTitle(item);
                int index = player.getCurrentMediaItemIndex();
                if (index != currentChannel) {
                    previousChannel = currentChannel;
                    currentChannel = index;
                }
                audioChosen = false;
                player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                        .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
                        .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                        .build());
            }

            @Override
            public void onTracksChanged(Tracks tracks) {
                preferFrench(tracks);
                view.post(PlayerActivity.this::applyFormat);
            }

            @Override
            public void onVideoSizeChanged(VideoSize size) {
                view.post(PlayerActivity.this::applyFormat);
            }

            @Override
            public void onPositionDiscontinuity(Player.PositionInfo from, Player.PositionInfo to, int reason) {
                // passage automatique à l'épisode suivant : le précédent est terminé
                if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION && from.mediaItem != null) {
                    store(from.mediaItem.mediaId, from.positionMs, from.positionMs);
                }
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_READY) retries = 0;
                // un direct ne se termine pas : le serveur a coupé, on se reconnecte
                if (playbackState == Player.STATE_ENDED && live && reconnect(true)) return;
                if (playbackState == Player.STATE_ENDED) {
                    saveCurrent();
                    finish();
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                boolean behind = error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW;
                boolean network = error.errorCode >= 2000 && error.errorCode < 3000;
                if ((behind || network) && reconnect(live)) return;
                Toast.makeText(PlayerActivity.this,
                        "Lecture impossible : " + error.getErrorCodeName(), Toast.LENGTH_LONG).show();
            }
        });
        player.prepare();
        player.play();
        showTitle(player.getCurrentMediaItem());
    }

    /** Relance la lecture après une coupure, trois fois au maximum. */
    private boolean reconnect(boolean toLiveEdge) {
        if (retries >= 3) return false;
        retries++;
        handler.postDelayed(() -> {
            if (player == null) return;
            if (toLiveEdge) player.seekToDefaultPosition();
            player.prepare();
        }, 1500L * retries);
        return true;
    }

    private void applyFormat() {
        if (player == null) return;
        view.setResizeMode(format == 1 ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                : format == 2 ? AspectRatioFrameLayout.RESIZE_MODE_FILL
                : AspectRatioFrameLayout.RESIZE_MODE_FIT);
        AspectRatioFrameLayout frame = view.findViewById(androidx.media3.ui.R.id.exo_content_frame);
        VideoSize size = player.getVideoSize();
        float ratio = size.height == 0 ? 0 : size.width * size.pixelWidthHeightRatio / size.height;
        if (format == 3) ratio = 16f / 9f;
        if (format == 4) ratio = 4f / 3f;
        if (frame != null && ratio > 0) frame.setAspectRatio(ratio);
    }

    private static boolean isFrench(Format f) {
        String language = f.language == null ? "" : f.language.toLowerCase(Locale.ROOT);
        String label = f.label == null ? "" : f.label.toLowerCase(Locale.ROOT);
        return language.startsWith("fr") || label.contains("fran") || label.contains("french")
                || label.startsWith("vf");
    }

    /** Certains fichiers n'indiquent le français que dans le nom de la piste. */
    private void preferFrench(Tracks tracks) {
        if (audioChosen) return;
        for (Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != C.TRACK_TYPE_AUDIO) continue;
            for (int i = 0; i < group.length; i++) {
                if (group.isTrackSupported(i) && isFrench(group.getTrackFormat(i))) {
                    audioChosen = true;
                    if (!group.isTrackSelected(i)) select(group, i);
                    return;
                }
            }
        }
    }

    private void select(Tracks.Group group, int index) {
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .setTrackTypeDisabled(group.getType(), false)
                .setOverrideForType(new TrackSelectionOverride(group.getMediaTrackGroup(), index))
                .build());
    }

    private static String describe(Format f, int number) {
        String name = f.language == null || f.language.equals("und")
                ? "Piste " + number : new Locale(f.language).getDisplayLanguage(Locale.FRENCH);
        if (f.label != null) name += " · " + f.label;
        return name;
    }

    private void openMenu() {
        view.hideController();
        String[] entries = {"Format de l'image : " + FORMATS[format], "Langue audio", "Sous-titres"};
        new AlertDialog.Builder(this)
                .setTitle("Réglages")
                .setItems(entries, (dialog, which) -> {
                    if (which == 0) chooseFormat();
                    else chooseTrack(which == 1 ? C.TRACK_TYPE_AUDIO : C.TRACK_TYPE_TEXT);
                })
                .show();
    }

    private void chooseFormat() {
        new AlertDialog.Builder(this)
                .setTitle("Format de l'image")
                .setSingleChoiceItems(FORMATS, format, (dialog, which) -> {
                    format = which;
                    applyFormat();
                    dialog.dismiss();
                })
                .show();
    }

    private void chooseTrack(int type) {
        boolean text = type == C.TRACK_TYPE_TEXT;
        List<String> names = new ArrayList<>();
        List<Tracks.Group> groups = new ArrayList<>();
        List<Integer> indexes = new ArrayList<>();
        int checked = -1;
        if (text) {
            names.add("Désactivés");
            groups.add(null);
            indexes.add(0);
            checked = 0;
        }
        for (Tracks.Group group : player.getCurrentTracks().getGroups()) {
            if (group.getType() != type) continue;
            for (int i = 0; i < group.length; i++) {
                if (group.isTrackSelected(i)) checked = names.size();
                String name = describe(group.getTrackFormat(i), text ? names.size() : names.size() + 1);
                if (!group.isTrackSupported(i)) name += " (non compatible avec cette TV)";
                names.add(name);
                groups.add(group);
                indexes.add(i);
            }
        }
        if (names.isEmpty()) {
            Toast.makeText(this, "Aucune piste disponible", Toast.LENGTH_SHORT).show();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle(text ? "Sous-titres" : "Langue audio")
                .setSingleChoiceItems(names.toArray(new String[0]), checked, (dialog, which) -> {
                    if (groups.get(which) == null) {
                        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                                .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                                .build());
                    } else if (!groups.get(which).isTrackSupported(indexes.get(which))) {
                        Toast.makeText(this, "Cette TV ne sait pas lire cette piste", Toast.LENGTH_LONG).show();
                    } else {
                        if (!text) audioChosen = true;
                        select(groups.get(which), indexes.get(which));
                    }
                    dialog.dismiss();
                })
                .show();
    }

    private void showTitle(MediaItem item) {
        if (item != null) showBanner(5000);
    }

    /** Affiche le titre et, en direct, le programme. Durée 0 : reste tant que les commandes sont visibles. */
    private void showBanner(long duration) {
        MediaItem item = player == null ? null : player.getCurrentMediaItem();
        if (item == null) return;
        String title = String.valueOf(item.mediaMetadata.title);
        handler.removeCallbacks(hideBanner);
        banner.setVisibility(View.VISIBLE);
        if (duration > 0) handler.postDelayed(hideBanner, duration);
        String url = epgUrls.get(item.mediaId);
        if (!live) {
            long ahead = player.getTotalBufferedDuration() / 1000;
            banner.setText(title + "\n▲ ▼ Réglages : image, langue, sous-titres     Tampon : "
                    + (ahead / 60) + " min " + (ahead % 60) + " s d'avance");
            return;
        }
        if (url == null || url.isEmpty()) {
            banner.setText(title);
            return;
        }
        banner.setText(title + "\nChargement du programme…");
        String key = item.mediaId;
        pool.execute(() -> {
            String guide = loadGuide(url);
            handler.post(() -> {
                // la chaîne a pu changer pendant le chargement
                MediaItem now = player == null ? null : player.getCurrentMediaItem();
                if (now != null && now.mediaId.equals(key)) banner.setText(title + "\n" + guide);
            });
        });
    }

    private String loadGuide(String url) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestProperty("User-Agent", "Velora/1.0");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            JSONArray list = new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8))
                    .getJSONArray("epg_listings");
            SimpleDateFormat hour = new SimpleDateFormat("HH:mm", Locale.FRANCE);
            long now = System.currentTimeMillis();
            StringBuilder text = new StringBuilder();
            int lines = 0;
            for (int i = 0; i < list.length() && lines < 5; i++) {
                JSONObject e = list.getJSONObject(i);
                long start = e.getLong("start_timestamp") * 1000;
                long stop = e.getLong("stop_timestamp") * 1000;
                if (stop <= now) continue;
                String name = new String(Base64.decode(e.optString("title"), Base64.DEFAULT), StandardCharsets.UTF_8);
                if (lines > 0) text.append('\n');
                text.append(start <= now ? "▶ " : "     ")
                        .append(hour.format(new Date(start))).append(" - ").append(hour.format(new Date(stop)))
                        .append("   ").append(name);
                if (start <= now) text.append("   (encore ").append((stop - now) / 60000).append(" min)");
                lines++;
            }
            return lines == 0 ? "Programme non disponible" : text.toString();
        } catch (Exception e) {
            return "Programme non disponible";
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private void saveCurrent() {
        MediaItem item = player == null ? null : player.getCurrentMediaItem();
        if (item == null) return;
        long duration = player.getDuration();
        // tant que la durée n'est pas connue, ne pas écraser la reprise existante
        if (!live && duration <= 0) return;
        store(item.mediaId, player.getCurrentPosition(), Math.max(duration, 0));
    }

    private void store(String key, long position, long duration) {
        SharedPreferences prefs = getSharedPreferences("player", MODE_PRIVATE);
        try {
            JSONObject all = new JSONObject(prefs.getString("progress", "{}"));
            all.put(key, new JSONObject()
                    .put("pos", position)
                    .put("dur", duration)
                    .put("at", System.currentTimeMillis()));
            prefs.edit().putString("progress", all.toString()).commit();
        } catch (JSONException ignored) {
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if (code == KeyEvent.KEYCODE_BACK || player == null) {
            return super.dispatchKeyEvent(event);
        }
        boolean down = event.getAction() == KeyEvent.ACTION_DOWN;
        boolean first = down && event.getRepeatCount() == 0;
        boolean ok = code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER
                || code == KeyEvent.KEYCODE_NUMPAD_ENTER;
        boolean up = code == KeyEvent.KEYCODE_DPAD_UP;
        boolean bottom = code == KeyEvent.KEYCODE_DPAD_DOWN;
        boolean left = code == KeyEvent.KEYCODE_DPAD_LEFT;
        boolean right = code == KeyEvent.KEYCODE_DPAD_RIGHT;
        boolean menu = code == KeyEvent.KEYCODE_MENU || code == KeyEvent.KEYCODE_SETTINGS;

        if (live) {
            // liste ouverte : la télécommande parcourt les chaînes
            if (channels.getVisibility() == View.VISIBLE) {
                if (left) {
                    if (first) closeChannels();
                    return true;
                }
                return super.dispatchKeyEvent(event);
            }
            boolean next = up || code == KeyEvent.KEYCODE_CHANNEL_UP;
            boolean prev = bottom || code == KeyEvent.KEYCODE_CHANNEL_DOWN;
            if (next || prev) {
                int n = player.getMediaItemCount();
                if (down && n > 1) zap((player.getCurrentMediaItemIndex() + (next ? 1 : n - 1)) % n);
                return true;
            }
            if (left) {
                if (first && previousChannel >= 0) zap(previousChannel);
                return true;
            }
            if (right || code == KeyEvent.KEYCODE_INFO || code == KeyEvent.KEYCODE_GUIDE) {
                if (first) showBanner(8000);
                return true;
            }
            if (code >= KeyEvent.KEYCODE_0 && code <= KeyEvent.KEYCODE_9) {
                if (first) typeNumber(code - KeyEvent.KEYCODE_0);
                return true;
            }
            if (ok) {
                // appui court : liste des chaînes ; appui maintenu : réglages
                if (first) {
                    menuKey = code;
                } else if (menuKey == code && down && event.getEventTime() - event.getDownTime() > 600) {
                    menuKey = 0;
                    banner.setVisibility(View.GONE);
                    openMenu();
                } else if (menuKey == code && !down) {
                    menuKey = 0;
                    openChannels();
                }
                return true;
            }
            if (menu) return menuPress(event);
        } else {
            // films et séries : les touches agissent toujours, que les commandes soient affichées ou non
            if (up || bottom || menu) return menuPress(event);
            if (ok || code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
                if (first) {
                    if (player.isPlaying()) player.pause();
                    else player.play();
                    view.showController();
                }
                return true;
            }
            boolean back = left || code == KeyEvent.KEYCODE_MEDIA_REWIND;
            boolean forward = right || code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD;
            if (back || forward) {
                if (down) {
                    if (back) player.seekBack();
                    else player.seekForward();
                    view.showController();
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private void zap(int index) {
        player.seekToDefaultPosition(index);
        player.prepare();
        player.play();
        saveCurrent();
    }

    /** Numéro de chaîne tapé à la télécommande : la position dans la liste en cours. */
    private void typeNumber(int digit) {
        if (typed.length() >= 5) typed = "";
        typed += digit;
        handler.removeCallbacks(hideBanner);
        banner.setText("Chaîne " + typed);
        banner.setVisibility(View.VISIBLE);
        handler.removeCallbacks(jump);
        handler.postDelayed(jump, 1500);
    }

    private void openChannels() {
        banner.setVisibility(View.GONE);
        channels.setVisibility(View.VISIBLE);
        channels.requestFocus();
        channels.setSelectionFromTop(player.getCurrentMediaItemIndex(), channels.getHeight() / 3);
        adapter.notifyDataSetChanged();
        handler.removeCallbacks(loadVisible);
        handler.postDelayed(loadVisible, 300);
    }

    private void closeChannels() {
        handler.removeCallbacks(loadVisible);
        channels.setVisibility(View.GONE);
        view.requestFocus();
    }

    /** Programme en cours, seulement pour les chaînes affichées, pour ne pas surcharger le serveur. */
    private void loadVisibleGuides() {
        if (player == null || channels.getVisibility() != View.VISIBLE) return;
        int last = Math.min(channels.getLastVisiblePosition(), player.getMediaItemCount() - 1);
        for (int i = Math.max(channels.getFirstVisiblePosition(), 0); i <= last; i++) {
            String key = player.getMediaItemAt(i).mediaId;
            String url = epgUrls.get(key);
            Long asked = askedAt.get(key);
            long now = System.currentTimeMillis();
            if (url == null || url.isEmpty() || (asked != null && now - asked < 300000)) continue;
            askedAt.put(key, now);
            guidePool.execute(() -> {
                String first = loadGuide(url).split("\n")[0];
                handler.post(() -> {
                    nowPlaying.put(key, first.startsWith("▶") ? first : "");
                    adapter.notifyDataSetChanged();
                });
            });
        }
    }

    private class ChannelAdapter extends BaseAdapter {
        @Override
        public int getCount() {
            return player == null ? 0 : player.getMediaItemCount();
        }

        @Override
        public Object getItem(int position) {
            return position;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public View getView(int position, View recycled, ViewGroup parent) {
            TextView row = recycled instanceof TextView ? (TextView) recycled : new TextView(PlayerActivity.this);
            int pad = (int) (12 * getResources().getDisplayMetrics().density);
            row.setPadding(pad * 2, pad, pad, pad);
            row.setTextColor(0xFFFFFFFF);
            row.setTextSize(17);
            row.setLines(2);
            row.setEllipsize(TextUtils.TruncateAt.END);
            MediaItem item = player.getMediaItemAt(position);
            String guide = nowPlaying.get(item.mediaId);
            String mark = position == player.getCurrentMediaItemIndex() ? "● " : "";
            row.setText(mark + (position + 1) + "   " + item.mediaMetadata.title + "\n" + (guide == null ? "" : guide));
            return row;
        }
    }

    /** Ouvre les réglages au relâchement, pour ignorer la touche OK qui a servi à lancer la vidéo. */
    private boolean menuPress(KeyEvent event) {
        int code = event.getKeyCode();
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            if (event.getRepeatCount() == 0) menuKey = code;
        } else if (menuKey == code) {
            menuKey = 0;
            banner.setVisibility(View.GONE);
            openMenu();
        }
        return true;
    }

    @Override
    public void onBackPressed() {
        if (channels.getVisibility() == View.VISIBLE) {
            closeChannels();
            return;
        }
        saveCurrent();
        setResult(RESULT_OK);
        finish();
    }

    @Override
    protected void onResume() {
        super.onResume();
        view.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        handler.postDelayed(autosave, 10000);
    }

    @Override
    protected void onPause() {
        saveCurrent();
        handler.removeCallbacks(autosave);
        player.pause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(autosave);
        handler.removeCallbacksAndMessages(null);
        pool.shutdownNow();
        guidePool.shutdownNow();
        player.release();
        player = null;
        super.onDestroy();
    }
}
