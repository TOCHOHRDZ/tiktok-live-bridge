if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M
    && !android.provider.Settings.canDrawOverlays(this)) {
    Intent intent = new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
    intent.setData(android.net.Uri.parse("package:" + getPackageName()));
    startActivity(intent);
    finish();
    return;
}

try {
    final android.view.WindowManager wm = (android.view.WindowManager) getSystemService(WINDOW_SERVICE);
    final android.os.Handler mainHandler = new android.os.Handler(android.os.Looper.getMainLooper());

    final String BASE_URL = "https://tiktok-live-bridge-bw27.onrender.com";
    final long[] ultimoId = new long[]{0L};
    final boolean[] listoHistorial = new boolean[]{false};
    final boolean[] botActivo = new boolean[]{true};
    final boolean[] conectado = new boolean[]{false};
    final String[] cmdVoz = new String[]{"!voz"};
    final float[] velVoz = new float[]{1.0f};
    final int[] volBotPct = new int[]{100};
    final String[] liveId = new String[]{""};
    final String[] estadoTexto = new String[]{"Desconectado"};

    final String[] ultimoUsuarioReal = new String[]{"Seguidor"};
    final String[] ultimoAvatarReal = new String[]{""};

    // === CONTADOR DE TAPS Y CACHÉ DE PERFIL POR USUARIO ===
    final java.util.Map<String, Integer> tapsPorUsuario = new java.util.HashMap<String, Integer>();
    final java.util.Map<String, String> avatarPorUsuario = new java.util.HashMap<String, String>();

    final android.content.SharedPreferences prefs = getSharedPreferences("bot_live_prefs", MODE_PRIVATE);
    final String[] uriSonidoRosa = new String[]{prefs.getString("audio_rosa", "")};
    final String[] uriSonidoFollow = new String[]{prefs.getString("audio_follow", "")};
    final String[] uriSonidoRegalo = new String[]{prefs.getString("audio_regalo", "")};
    final String[] uriSonidoAlerta = new String[]{prefs.getString("audio_alerta", "")};
    final String[] uriSonidoBaile = new String[]{prefs.getString("audio_baile", "")};

    // Slot seleccionado: 1, 2, 3 o 4 (Equipo/Predeterminado)
    final int[] slotRosa = new int[]{prefs.getInt("slot_rosa", 1)};
    final int[] slotFollow = new int[]{prefs.getInt("slot_follow", 1)};
    final int[] slotRegalo = new int[]{prefs.getInt("slot_regalo", 1)};
    final int[] slotAlerta = new int[]{prefs.getInt("slot_alerta", 2)}; // Por defecto alerta_2 para !wow
    final int[] slotBaile = new int[]{prefs.getInt("slot_baile", 1)};

    // === ACCIONES DE LIVE (NOTIFICACIÓN ESPECIAL Y SONIDOS) ===
    final boolean[] animSeguirActiva = new boolean[]{true};
    final boolean[] sonidoRosaActivo = new boolean[]{true};
    final boolean[] sonidoFollowActivo = new boolean[]{true};
    final boolean[] sonidoRegaloActivo = new boolean[]{true};
    final boolean[] sonidoAlertaActivo = new boolean[]{true};
    final boolean[] sonidoBaileActivo = new boolean[]{true};
    final String[] textoAnimSeguir = new String[]{"gracias por seguirme"};
    final int[] modoSelectorSonido = new int[]{0}; // 1=rosa, 2=follow, 3=regalo, 4=alerta, 5=baile

    // === COMANDOS EXTRA SEPARADOS (!wow Y !baile) ===
    final java.util.List<String> comandosExtra = new java.util.ArrayList<String>();
    comandosExtra.add("!wow");
    comandosExtra.add("!baile");
    final String[] textoComandosExtra = new String[]{"!wow, !baile"};

    // === LISTA PREDETERMINADA + PERSONALIZADA DE PALABRAS BLOQUEADAS ===
    final String[] bloqueadasBase = new String[]{
        "puto", "puta", "putos", "putas", "pendejo", "pendeja", "pendejos",
        "idiota", "idiotas", "imbecil", "imbécil", "estupido", "estúpido",
        "estupida", "estúpida", "verga", "vergazo", "chingar", "chingada",
        "chingado", "chingatumadre", "cabron", "cabrón", "cabrona", "culero",
        "culera", "mierda", "zorra", "perra", "mamada", "mamon", "mamón",
        "joto", "maricon", "maricón", "naco", "naca", "pinche", "pinches",
        "basura", "maldito", "maldita"
    };
    final java.util.List<String> palabrasBloqueadas = new java.util.ArrayList<String>();
    for (int i = 0; i < bloqueadasBase.length; i++) {
        palabrasBloqueadas.add(bloqueadasBase[i]);
    }
    final String[] textoBloqueadasExtra = new String[]{""};

    // === VOCES DISPONIBLES EN TTS ===
    final java.util.List<android.speech.tts.Voice> listaVoces = new java.util.ArrayList<android.speech.tts.Voice>();
    final java.util.List<String> nombresVoces = new java.util.ArrayList<String>();
    final int[] indiceVoz = new int[]{-1};

    final android.speech.tts.TextToSpeech[] tts = new android.speech.tts.TextToSpeech[1];
    tts[0] = new android.speech.tts.TextToSpeech(this, new android.speech.tts.TextToSpeech.OnInitListener() {
        @Override
        public void onInit(int status) {
            if (status == android.speech.tts.TextToSpeech.SUCCESS && tts[0] != null) {
                tts[0].setLanguage(new java.util.Locale("es", "MX"));
                tts[0].setPitch(1.0f);
                tts[0].setSpeechRate(velVoz[0]);

                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
                    java.util.Set<android.speech.tts.Voice> voices = tts[0].getVoices();
                    if (voices != null) {
                        java.util.List<android.speech.tts.Voice> vocesEs = new java.util.ArrayList<android.speech.tts.Voice>();
                        java.util.List<android.speech.tts.Voice> otrasVoces = new java.util.ArrayList<android.speech.tts.Voice>();
                        for (android.speech.tts.Voice v : voices) {
                            if (v == null) continue;
                            if (v.getLocale() != null && "es".equalsIgnoreCase(v.getLocale().getLanguage())) {
                                vocesEs.add(v);
                            } else {
                                otrasVoces.add(v);
                            }
                        }
                        listaVoces.addAll(vocesEs);
                        listaVoces.addAll(otrasVoces);

                        for (int i = 0; i < listaVoces.size(); i++) {
                            android.speech.tts.Voice v = listaVoces.get(i);
                            String loc = v.getLocale() != null ? v.getLocale().toString() : "";
                            String n = v.getName();
                            if (n != null && n.length() > 22) {
                                n = n.substring(n.length() - 22);
                            }
                            nombresVoces.add((i + 1) + "/" + listaVoces.size() + " [" + loc + "] " + n);
                        }

                        if (!listaVoces.isEmpty()) {
                            indiceVoz[0] = 0;
                            tts[0].setVoice(listaVoces.get(0));
                        }
                    }
                }
            }
        }
    });

    // === HELPER PARA CARGAR AUDIO DESDE URI, RAW O ASSETS ===
    final android.media.MediaPlayer[] reproductor = new android.media.MediaPlayer[1];

    final Runnable[] reproducirSonidoConfigurado = new Runnable[1];
    final String[] categoriaAudioActual = new String[]{"rosa"}; // "rosa", "follow", "regalo", "alerta", "baile"

    reproducirSonidoConfigurado[0] = new Runnable() {
        @Override
        public void run() {
            if (volBotPct[0] <= 0) return;

            String cat = categoriaAudioActual[0];
            boolean activo = true;
            int slot = 1;
            String uriCustom = "";
            String[] candidatosNombre;

            if ("follow".equals(cat)) {
                activo = sonidoFollowActivo[0];
                slot = slotFollow[0];
                uriCustom = uriSonidoFollow[0];
                candidatosNombre = (slot == 1)
                    ? new String[]{"follow_1", "alerta_follow"}
                    : (slot == 2)
                        ? new String[]{"follow_2", "alerta_follow"}
                        : new String[]{"follow_3", "alerta_follow"};
            } else if ("regalo".equals(cat)) {
                activo = sonidoRegaloActivo[0];
                slot = slotRegalo[0];
                uriCustom = uriSonidoRegalo[0];
                candidatosNombre = (slot == 1)
                    ? new String[]{"regalo_1", "alerta_regalo", "alerta_rosa"}
                    : (slot == 2)
                        ? new String[]{"regalo_2", "alerta_regalo", "alerta_rosa"}
                        : new String[]{"regalo_3", "alerta_regalo", "alerta_rosa"};
            } else if ("alerta".equals(cat)) {
                activo = sonidoAlertaActivo[0];
                slot = slotAlerta[0];
                uriCustom = uriSonidoAlerta[0];
                candidatosNombre = (slot == 1)
                    ? new String[]{"wow_1", "alerta_1", "alerta_wow"}
                    : (slot == 2)
                        ? new String[]{"alerta_2", "wow_2", "alerta_wow"}
                        : new String[]{"alerta_3", "wow_3", "alerta_wow"};
            } else if ("baile".equals(cat)) {
                activo = sonidoBaileActivo[0];
                slot = slotBaile[0];
                uriCustom = uriSonidoBaile[0];
                candidatosNombre = (slot == 1)
                    ? new String[]{"baile_1", "alerta_baile", "alerta_2"}
                    : (slot == 2)
                        ? new String[]{"baile_2", "alerta_baile", "alerta_2"}
                        : new String[]{"baile_3", "alerta_baile", "alerta_2"};
            } else {
                activo = sonidoRosaActivo[0];
                slot = slotRosa[0];
                uriCustom = uriSonidoRosa[0];
                candidatosNombre = (slot == 1)
                    ? new String[]{"rosa_1", "alerta_rosa"}
                    : (slot == 2)
                        ? new String[]{"rosa_2", "alerta_rosa"}
                        : new String[]{"rosa_3", "alerta_rosa"};
            }

            if (!activo) return;

            try {
                float vol = Math.max(0f, Math.min(1f, volBotPct[0] / 100f));
                if (reproductor[0] != null) {
                    try { reproductor[0].stop(); } catch (Exception ignored) {}
                    try { reproductor[0].release(); } catch (Exception ignored) {}
                    reproductor[0] = null;
                }

                if (slot == 4 && !uriCustom.isEmpty()) {
                    try {
                        android.net.Uri u = android.net.Uri.parse(uriCustom);
                        android.media.MediaPlayer mp = new android.media.MediaPlayer();
                        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
                            mp.setAudioAttributes(
                                new android.media.AudioAttributes.Builder()
                                    .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC)
                                    .build()
                            );
                        } else {
                            mp.setAudioStreamType(android.media.AudioManager.STREAM_MUSIC);
                        }
                        mp.setDataSource(getApplicationContext(), u);
                        mp.prepare();
                        reproductor[0] = mp;
                    } catch (Exception ignored) {
                        reproductor[0] = null;
                    }
                }

                for (int i = 0; i < candidatosNombre.length && reproductor[0] == null; i++) {
                    int resRaw = getResources().getIdentifier(candidatosNombre[i], "raw", getPackageName());
                    if (resRaw != 0) {
                        reproductor[0] = android.media.MediaPlayer.create(getApplicationContext(), resRaw);
                    }
                }

                for (int i = 0; i < candidatosNombre.length && reproductor[0] == null; i++) {
                    String base = candidatosNombre[i];
                    String[] exts = new String[]{"", ".mp3", ".ogg", ".wav", ".m4a"};
                    for (int e = 0; e < exts.length && reproductor[0] == null; e++) {
                        try {
                            android.content.res.AssetFileDescriptor afd = getAssets().openFd(base + exts[e]);
                            android.media.MediaPlayer mpAsset = new android.media.MediaPlayer();
                            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
                                mpAsset.setAudioAttributes(
                                    new android.media.AudioAttributes.Builder()
                                        .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                                        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC)
                                        .build()
                                );
                            } else {
                                mpAsset.setAudioStreamType(android.media.AudioManager.STREAM_MUSIC);
                            }
                            mpAsset.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
                            afd.close();
                            mpAsset.prepare();
                            reproductor[0] = mpAsset;
                        } catch (Exception ignored) {}
                    }
                }

                if (reproductor[0] == null) {
                    android.net.Uri notif = android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_NOTIFICATION);
                    if (notif != null) {
                        reproductor[0] = android.media.MediaPlayer.create(getApplicationContext(), notif);
                    }
                }

                if (reproductor[0] != null) {
                    reproductor[0].setVolume(vol, vol);
                    reproductor[0].setOnCompletionListener(new android.media.MediaPlayer.OnCompletionListener() {
                        @Override
                        public void onCompletion(android.media.MediaPlayer mp) {
                            try { mp.release(); } catch (Exception ignored) {}
                            if (reproductor[0] == mp) reproductor[0] = null;
                        }
                    });
                    reproductor[0].start();
                }
            } catch (Exception ex) {
                android.widget.Toast.makeText(
                    getApplicationContext(),
                    "Error audio: " + ex.getMessage(),
                    android.widget.Toast.LENGTH_SHORT
                ).show();
            }
        }
    };

    final Runnable reproducirAlertaRosa = new Runnable() {
        @Override
        public void run() {
            categoriaAudioActual[0] = "rosa";
            reproducirSonidoConfigurado[0].run();
        }
    };

    final Runnable reproducirAlertaFollow = new Runnable() {
        @Override
        public void run() {
            categoriaAudioActual[0] = "follow";
            reproducirSonidoConfigurado[0].run();
        }
    };

    final Runnable reproducirAlertaRegalo = new Runnable() {
        @Override
        public void run() {
            categoriaAudioActual[0] = "regalo";
            reproducirSonidoConfigurado[0].run();
        }
    };

    final Runnable reproducirTonoWow = new Runnable() {
        @Override
        public void run() {
            categoriaAudioActual[0] = "alerta";
            reproducirSonidoConfigurado[0].run();
        }
    };

    final Runnable reproducirTonoBaile = new Runnable() {
        @Override
        public void run() {
            categoriaAudioActual[0] = "baile";
            reproducirSonidoConfigurado[0].run();
        }
    };

    // === RECURSOS DE FOTO DE RESPALDO ===
    final int resGatoAlien = getResources().getIdentifier("gato_alien", "drawable", getPackageName());
    final int resTochoFallback = getResources().getIdentifier("tocho1", "drawable", getPackageName());
    final int resFallbackNotif = resGatoAlien != 0 ? resGatoAlien : resTochoFallback;

    // === NOTIFICACIÓN ESPECIAL DE SEGUIDOR ===
    final android.widget.LinearLayout notificacionSeguidor = new android.widget.LinearLayout(this);
    notificacionSeguidor.setOrientation(android.widget.LinearLayout.HORIZONTAL);
    notificacionSeguidor.setGravity(android.view.Gravity.CENTER_VERTICAL);
    notificacionSeguidor.setPadding(24, 18, 30, 18);

    android.graphics.drawable.GradientDrawable bgNotif = new android.graphics.drawable.GradientDrawable();
    bgNotif.setColor(0xF0141022);
    bgNotif.setCornerRadius(50f);
    bgNotif.setStroke(3, 0xCCFF4081);
    notificacionSeguidor.setBackground(bgNotif);

    final android.widget.ImageView fotoNotifSeguidor = new android.widget.ImageView(this);
    if (resFallbackNotif != 0) fotoNotifSeguidor.setImageResource(resFallbackNotif);
    fotoNotifSeguidor.setScaleType(android.widget.ImageView.ScaleType.CENTER_CROP);
    notificacionSeguidor.addView(fotoNotifSeguidor, new android.widget.LinearLayout.LayoutParams(128, 128));

    final android.widget.LinearLayout textosNotifSeguidor = new android.widget.LinearLayout(this);
    textosNotifSeguidor.setOrientation(android.widget.LinearLayout.VERTICAL);
    textosNotifSeguidor.setPadding(20, 0, 0, 0);

    final android.widget.TextView nombreNotifSeguidor = new android.widget.TextView(this);
    nombreNotifSeguidor.setText("Seguidor");
    nombreNotifSeguidor.setTextColor(0xFFFF80AB);
    nombreNotifSeguidor.setTextSize(16f);
    nombreNotifSeguidor.setTypeface(null, android.graphics.Typeface.BOLD);
    nombreNotifSeguidor.setSingleLine(true);
    textosNotifSeguidor.addView(nombreNotifSeguidor);

    final android.widget.TextView fraseNotifSeguidor = new android.widget.TextView(this);
    fraseNotifSeguidor.setText("gracias por seguirme");
    fraseNotifSeguidor.setTextColor(0xFFFFFFFF);
    fraseNotifSeguidor.setTextSize(14f);
    fraseNotifSeguidor.setTypeface(null, android.graphics.Typeface.BOLD);
    fraseNotifSeguidor.setSingleLine(true);
    textosNotifSeguidor.addView(fraseNotifSeguidor);

    notificacionSeguidor.addView(textosNotifSeguidor);

    final android.view.WindowManager.LayoutParams pNotifSeguidor = new android.view.WindowManager.LayoutParams(
        620,
        android.view.WindowManager.LayoutParams.WRAP_CONTENT,
        android.view.WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | android.view.WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
        android.graphics.PixelFormat.TRANSLUCENT
    );
    pNotifSeguidor.gravity = android.view.Gravity.TOP | android.view.Gravity.CENTER_HORIZONTAL;
    pNotifSeguidor.y = 140;

    final boolean[] notifSeguidorVisible = new boolean[]{false};
    final Runnable[] ocultarNotifSeguidor = new Runnable[1];
    ocultarNotifSeguidor[0] = new Runnable() {
        @Override
        public void run() {
            if (!notifSeguidorVisible[0]) return;
            notificacionSeguidor.animate()
                .alpha(0f)
                .translationY(-35f)
                .setDuration(250)
                .withEndAction(new Runnable() {
                    @Override
                    public void run() {
                        if (notifSeguidorVisible[0]) {
                            try { wm.removeView(notificacionSeguidor); } catch (Exception ignored) {}
                            notifSeguidorVisible[0] = false;
                        }
                    }
                })
                .start();
        }
    };

    final String[] nombreSeguidorActual = new String[]{"Seguidor"};
    final String[] avatarUrlActual = new String[]{""};

    final Runnable desplegarNotifSeguidor = new Runnable() {
        @Override
        public void run() {
            String frase = textoAnimSeguir[0].trim().isEmpty() ? "gracias por seguirme" : textoAnimSeguir[0].trim();
            nombreNotifSeguidor.setText(nombreSeguidorActual[0]);
            fraseNotifSeguidor.setText(frase);

            if (!notifSeguidorVisible[0]) {
                try {
                    wm.addView(notificacionSeguidor, pNotifSeguidor);
                    notifSeguidorVisible[0] = true;
                } catch (Exception ignored) {}
            }

            notificacionSeguidor.setAlpha(0f);
            notificacionSeguidor.setTranslationY(-28f);
            notificacionSeguidor.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(280)
                .setInterpolator(new android.view.animation.DecelerateInterpolator())
                .start();

            if (tts[0] != null && volBotPct[0] > 0) {
                android.os.Bundle params = new android.os.Bundle();
                params.putFloat(android.speech.tts.TextToSpeech.Engine.KEY_PARAM_VOLUME, Math.max(0f, Math.min(1f, volBotPct[0] / 100f)));
                tts[0].setPitch(1.0f);
                tts[0].setSpeechRate(velVoz[0]);
                tts[0].speak(frase, android.speech.tts.TextToSpeech.QUEUE_ADD, params, "seg_" + System.nanoTime());
            }

            mainHandler.removeCallbacks(ocultarNotifSeguidor[0]);
            mainHandler.postDelayed(ocultarNotifSeguidor[0], 3500);
        }
    };

    final Runnable dispararNotificacionSeguidor = new Runnable() {
        @Override
        public void run() {
            if (!animSeguirActiva[0]) return;

            String nombreCandidato = nombreSeguidorActual[0];
            if (nombreCandidato == null || nombreCandidato.trim().isEmpty() || "Usuario".equalsIgnoreCase(nombreCandidato.trim())) {
                nombreCandidato = ultimoUsuarioReal[0];
            }
            nombreSeguidorActual[0] = nombreCandidato;

            final String urlFoto = avatarUrlActual[0] != null ? avatarUrlActual[0].trim() : "";
            nombreNotifSeguidor.setText(nombreSeguidorActual[0]);
            if (resFallbackNotif != 0) {
                fotoNotifSeguidor.setImageResource(resFallbackNotif);
            }

            if (urlFoto.startsWith("http://") || urlFoto.startsWith("https://")) {
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        java.net.HttpURLConnection imgConn = null;
                        android.graphics.Bitmap bmpCircular = null;
                        try {
                            String actualUrl = urlFoto;
                            for (int hop = 0; hop < 3; hop++) {
                                imgConn = (java.net.HttpURLConnection) new java.net.URL(actualUrl).openConnection();
                                imgConn.setInstanceFollowRedirects(true);
                                imgConn.setRequestProperty("User-Agent", "Mozilla/5.0");
                                imgConn.setConnectTimeout(7000);
                                imgConn.setReadTimeout(7000);
                                int code = imgConn.getResponseCode();
                                if (code == java.net.HttpURLConnection.HTTP_MOVED_PERM
                                    || code == java.net.HttpURLConnection.HTTP_MOVED_TEMP
                                    || code == 307 || code == 308) {
                                    String loc = imgConn.getHeaderField("Location");
                                    imgConn.disconnect();
                                    if (loc != null && !loc.isEmpty()) {
                                        actualUrl = loc;
                                        continue;
                                    }
                                }
                                if (code == 200) {
                                    java.io.InputStream is = imgConn.getInputStream();
                                    android.graphics.Bitmap raw = android.graphics.BitmapFactory.decodeStream(is);
                                    is.close();
                                    if (raw != null) {
                                        int size = Math.min(raw.getWidth(), raw.getHeight());
                                        int x = (raw.getWidth() - size) / 2;
                                        int y = (raw.getHeight() - size) / 2;
                                        android.graphics.Bitmap square = android.graphics.Bitmap.createBitmap(raw, x, y, size, size);
                                        android.graphics.Bitmap scaled = android.graphics.Bitmap.createScaledBitmap(square, 128, 128, true);
                                        bmpCircular = android.graphics.Bitmap.createBitmap(128, 128, android.graphics.Bitmap.Config.ARGB_8888);
                                        android.graphics.Canvas canvas = new android.graphics.Canvas(bmpCircular);
                                        android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
                                        canvas.drawCircle(64f, 64f, 64f, paint);
                                        paint.setXfermode(new android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.SRC_IN));
                                        canvas.drawBitmap(scaled, 0f, 0f, paint);
                                    }
                                }
                                break;
                            }
                        } catch (Exception ignored) {
                        } finally {
                            if (imgConn != null) imgConn.disconnect();
                        }

                        final android.graphics.Bitmap fotoLista = bmpCircular;
                        mainHandler.post(new Runnable() {
                            @Override
                            public void run() {
                                if (fotoLista != null) {
                                    fotoNotifSeguidor.setImageBitmap(fotoLista);
                                } else if (resFallbackNotif != 0) {
                                    fotoNotifSeguidor.setImageResource(resFallbackNotif);
                                }
                                desplegarNotifSeguidor.run();
                            }
                        });
                    }
                }).start();
            } else {
                desplegarNotifSeguidor.run();
            }
        }
    };

    // === BANNER DE !info (NOMBRE, FOTO Y TAPS ACUMULADOS) ===
    final android.widget.LinearLayout bannerInfo = new android.widget.LinearLayout(this);
    bannerInfo.setOrientation(android.widget.LinearLayout.HORIZONTAL);
    bannerInfo.setGravity(android.view.Gravity.CENTER_VERTICAL);
    bannerInfo.setPadding(24, 18, 30, 18);

    android.graphics.drawable.GradientDrawable bgBannerInfo = new android.graphics.drawable.GradientDrawable();
    bgBannerInfo.setColor(0xF218142B);
    bgBannerInfo.setCornerRadius(50f);
    bgBannerInfo.setStroke(3, 0xCC7C4DFF);
    bannerInfo.setBackground(bgBannerInfo);

    final android.widget.ImageView fotoBannerInfo = new android.widget.ImageView(this);
    if (resFallbackNotif != 0) fotoBannerInfo.setImageResource(resFallbackNotif);
    fotoBannerInfo.setScaleType(android.widget.ImageView.ScaleType.CENTER_CROP);
    bannerInfo.addView(fotoBannerInfo, new android.widget.LinearLayout.LayoutParams(128, 128));

    final android.widget.LinearLayout textosBannerInfo = new android.widget.LinearLayout(this);
    textosBannerInfo.setOrientation(android.widget.LinearLayout.VERTICAL);
    textosBannerInfo.setPadding(20, 0, 0, 0);

    final android.widget.TextView tvNombreBannerInfo = new android.widget.TextView(this);
    tvNombreBannerInfo.setText("Usuario");
    tvNombreBannerInfo.setTextColor(0xFFB388FF);
    tvNombreBannerInfo.setTextSize(16f);
    tvNombreBannerInfo.setTypeface(null, android.graphics.Typeface.BOLD);
    tvNombreBannerInfo.setSingleLine(true);
    textosBannerInfo.addView(tvNombreBannerInfo);

    final android.widget.TextView tvTapsBannerInfo = new android.widget.TextView(this);
    tvTapsBannerInfo.setText("Taps: 0");
    tvTapsBannerInfo.setTextColor(0xFFFFFFFF);
    tvTapsBannerInfo.setTextSize(14f);
    tvTapsBannerInfo.setTypeface(null, android.graphics.Typeface.BOLD);
    tvTapsBannerInfo.setSingleLine(true);
    textosBannerInfo.addView(tvTapsBannerInfo);

    bannerInfo.addView(textosBannerInfo);

    final android.view.WindowManager.LayoutParams pBannerInfo = new android.view.WindowManager.LayoutParams(
        640,
        android.view.WindowManager.LayoutParams.WRAP_CONTENT,
        android.view.WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | android.view.WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
        android.graphics.PixelFormat.TRANSLUCENT
    );
    pBannerInfo.gravity = android.view.Gravity.TOP | android.view.Gravity.CENTER_HORIZONTAL;
    pBannerInfo.y = 290;

    final boolean[] bannerInfoVisible = new boolean[]{false};
    final Runnable[] ocultarBannerInfo = new Runnable[1];
    ocultarBannerInfo[0] = new Runnable() {
        @Override
        public void run() {
            if (!bannerInfoVisible[0]) return;
            bannerInfo.animate()
                .alpha(0f)
                .translationY(-35f)
                .setDuration(250)
                .withEndAction(new Runnable() {
                    @Override
                    public void run() {
                        if (bannerInfoVisible[0]) {
                            try { wm.removeView(bannerInfo); } catch (Exception ignored) {}
                            bannerInfoVisible[0] = false;
                        }
                    }
                })
                .start();
        }
    };

    final String[] nombreInfoActual = new String[]{"Usuario"};
    final int[] tapsInfoActual = new int[]{0};
    final String[] avatarInfoActual = new String[]{""};

    final Runnable desplegarBannerInfo = new Runnable() {
        @Override
        public void run() {
            tvNombreBannerInfo.setText(nombreInfoActual[0]);
            tvTapsBannerInfo.setText("Taps: " + tapsInfoActual[0]);

            if (!bannerInfoVisible[0]) {
                try {
                    wm.addView(bannerInfo, pBannerInfo);
                    bannerInfoVisible[0] = true;
                } catch (Exception ignored) {}
            }

            bannerInfo.setAlpha(0f);
            bannerInfo.setTranslationY(-28f);
            bannerInfo.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(280)
                .setInterpolator(new android.view.animation.DecelerateInterpolator())
                .start();

            mainHandler.removeCallbacks(ocultarBannerInfo[0]);
            mainHandler.postDelayed(ocultarBannerInfo[0], 4000);
        }
    };

    final Runnable dispararBannerInfo = new Runnable() {
        @Override
        public void run() {
            final String urlFoto = avatarInfoActual[0] != null ? avatarInfoActual[0].trim() : "";
            tvNombreBannerInfo.setText(nombreInfoActual[0]);
            tvTapsBannerInfo.setText("Taps: " + tapsInfoActual[0]);
            if (resFallbackNotif != 0) {
                fotoBannerInfo.setImageResource(resFallbackNotif);
            }

            if (urlFoto.startsWith("http://") || urlFoto.startsWith("https://")) {
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        java.net.HttpURLConnection imgConn = null;
                        android.graphics.Bitmap bmpCircular = null;
                        try {
                            String actualUrl = urlFoto;
                            for (int hop = 0; hop < 3; hop++) {
                                imgConn = (java.net.HttpURLConnection) new java.net.URL(actualUrl).openConnection();
                                imgConn.setInstanceFollowRedirects(true);
                                imgConn.setRequestProperty("User-Agent", "Mozilla/5.0");
                                imgConn.setConnectTimeout(7000);
                                imgConn.setReadTimeout(7000);
                                int code = imgConn.getResponseCode();
                                if (code == java.net.HttpURLConnection.HTTP_MOVED_PERM
                                    || code == java.net.HttpURLConnection.HTTP_MOVED_TEMP
                                    || code == 307 || code == 308) {
                                    String loc = imgConn.getHeaderField("Location");
                                    imgConn.disconnect();
                                    if (loc != null && !loc.isEmpty()) {
                                        actualUrl = loc;
                                        continue;
                                    }
                                }
                                if (code == 200) {
                                    java.io.InputStream is = imgConn.getInputStream();
                                    android.graphics.Bitmap raw = android.graphics.BitmapFactory.decodeStream(is);
                                    is.close();
                                    if (raw != null) {
                                        int size = Math.min(raw.getWidth(), raw.getHeight());
                                        int x = (raw.getWidth() - size) / 2;
                                        int y = (raw.getHeight() - size) / 2;
                                        android.graphics.Bitmap square = android.graphics.Bitmap.createBitmap(raw, x, y, size, size);
                                        android.graphics.Bitmap scaled = android.graphics.Bitmap.createScaledBitmap(square, 128, 128, true);
                                        bmpCircular = android.graphics.Bitmap.createBitmap(128, 128, android.graphics.Bitmap.Config.ARGB_8888);
                                        android.graphics.Canvas canvas = new android.graphics.Canvas(bmpCircular);
                                        android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
                                        canvas.drawCircle(64f, 64f, 64f, paint);
                                        paint.setXfermode(new android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.SRC_IN));
                                        canvas.drawBitmap(scaled, 0f, 0f, paint);
                                    }
                                }
                                break;
                            }
                        } catch (Exception ignored) {
                        } finally {
                            if (imgConn != null) imgConn.disconnect();
                        }

                        final android.graphics.Bitmap fotoLista = bmpCircular;
                        mainHandler.post(new Runnable() {
                            @Override
                            public void run() {
                                if (fotoLista != null) {
                                    fotoBannerInfo.setImageBitmap(fotoLista);
                                } else if (resFallbackNotif != 0) {
                                    fotoBannerInfo.setImageResource(resFallbackNotif);
                                }
                                desplegarBannerInfo.run();
                            }
                        });
                    }
                }).start();
            } else {
                desplegarBannerInfo.run();
            }
        }
    };

    // === LIMPIEZA DE EMOJIS / SÍMBOLOS RAROS, TAPS, !info, !wow, !baile Y FILTRO ===
    final String[] msgEntrante = new String[]{""};
    final String[] usuarioEntrante = new String[]{"Usuario"};
    final String[] tipoEventoEntrante = new String[]{"comment"};
    final String[] avatarUrlEntrante = new String[]{""};
    final int[] cantidadTapEntrante = new int[]{1};
    final int[] monedasRegaloEntrante = new int[]{0};

    final Runnable[] leerSiAplica = new Runnable[1];
    leerSiAplica[0] = new Runnable() {
        @Override
        public void run() {
            if (!conectado[0]) return;

            String tipo = tipoEventoEntrante[0] != null ? tipoEventoEntrante[0] : "comment";
            String rawMsg = msgEntrante[0] != null ? msgEntrante[0].trim() : "";
            String rawUser = usuarioEntrante[0] != null ? usuarioEntrante[0].trim() : "Usuario";
            String rawAvatar = avatarUrlEntrante[0] != null ? avatarUrlEntrante[0].trim() : "";
            int deltaTap = Math.max(1, cantidadTapEntrante[0]);
            int monedasRegalo = Math.max(0, monedasRegaloEntrante[0]);

            // Toma el identificador limpio (ej. marap300 / tocho0001) quitando decoraciones/emojis[span_3](start_span)[span_3](end_span)[span_4](start_span)[span_4](end_span)
            String usuarioLimpio = rawUser
                .replaceAll("[\\uD800-\\uDBFF][\\uDC00-\\uDFFF]", " ")
                .replaceAll("[\\u2600-\\u27BF\\u1F300-\\u1FAFF]", " ")
                .replaceAll("[^\\p{L}\\p{N}._-]", " ")
                .replaceAll("\\s+", " ")
                .trim();

            String claveUsuario = !usuarioLimpio.isEmpty() ? usuarioLimpio : "Usuario";

            if (!usuarioLimpio.isEmpty() && !"Usuario".equalsIgnoreCase(usuarioLimpio)) {
                ultimoUsuarioReal[0] = usuarioLimpio;
            }
            if (rawAvatar.startsWith("http://") || rawAvatar.startsWith("https://")) {
                ultimoAvatarReal[0] = rawAvatar;
                avatarPorUsuario.put(claveUsuario.toLowerCase(java.util.Locale.ROOT), rawAvatar);
            }

            String msgLower = rawMsg.toLowerCase(java.util.Locale.ROOT);

            // Detectar eventos de tap / like
            boolean esTap = "like".equalsIgnoreCase(tipo)
                || "likes".equalsIgnoreCase(tipo)
                || "tap".equalsIgnoreCase(tipo)
                || "taps".equalsIgnoreCase(tipo)
                || msgLower.contains("tap")
                || msgLower.contains("like")
                || msgLower.contains("me gusta");

            if (esTap) {
                String keyLower = claveUsuario.toLowerCase(java.util.Locale.ROOT);
                int actual = tapsPorUsuario.containsKey(keyLower) ? tapsPorUsuario.get(keyLower) : 0;
                tapsPorUsuario.put(keyLower, actual + deltaTap);
                return;
            }

            boolean esSeguidor = "follow".equalsIgnoreCase(tipo)
                || ("social".equalsIgnoreCase(tipo) && (msgLower.contains("sigui") || msgLower.contains("follow")))
                || (!"comment".equalsIgnoreCase(tipo) && !"gift".equalsIgnoreCase(tipo) && !"baile".equalsIgnoreCase(tipo) && (msgLower.contains("sigui") || msgLower.contains("follow")));

            if (esSeguidor) {
                nombreSeguidorActual[0] = (!usuarioLimpio.isEmpty() && !"Usuario".equalsIgnoreCase(usuarioLimpio))
                    ? usuarioLimpio
                    : ultimoUsuarioReal[0];
                avatarUrlActual[0] = rawAvatar;
                reproducirAlertaFollow.run();
                dispararNotificacionSeguidor.run();
                return;
            }

            boolean esBaileEvento = "baile".equalsIgnoreCase(tipo)
                || msgLower.contains("capibara")
                || msgLower.contains("capybara")
                || monedasRegalo > 30;

            if ("gift".equalsIgnoreCase(tipo) || "baile".equalsIgnoreCase(tipo)) {
                if (esBaileEvento) {
                    reproducirTonoBaile.run();
                    return;
                }
                if (msgLower.contains("rosa") || msgLower.contains("rose")) {
                    reproducirAlertaRosa.run();
                } else {
                    reproducirAlertaRegalo.run();
                }
                return;
            }

            if (!botActivo[0] || rawMsg.isEmpty()) return;

            String primerToken = msgLower.split("\\s+")[0];

            // Comando !info: muestra banner con nombre, foto y total de taps del usuario
            if ("!info".equals(primerToken)) {
                String keyLower = claveUsuario.toLowerCase(java.util.Locale.ROOT);
                int totalTaps = tapsPorUsuario.containsKey(keyLower) ? tapsPorUsuario.get(keyLower) : 0;
                String fotoGuardada = avatarPorUsuario.containsKey(keyLower) ? avatarPorUsuario.get(keyLower) : "";
                String fotoFinal = !rawAvatar.isEmpty() ? rawAvatar : (!fotoGuardada.isEmpty() ? fotoGuardada : ultimoAvatarReal[0]);

                nombreInfoActual[0] = claveUsuario;
                tapsInfoActual[0] = totalTaps;
                avatarInfoActual[0] = fotoFinal;
                dispararBannerInfo.run();
                return;
            }

            // Comandos separados: !wow y !baile
            if ("!wow".equals(primerToken)) {
                reproducirTonoWow.run();
                return;
            }
            if ("!baile".equals(primerToken)) {
                reproducirTonoBaile.run();
                return;
            }

            for (int k = 0; k < comandosExtra.size(); k++) {
                String cmdEx = comandosExtra.get(k).trim().toLowerCase(java.util.Locale.ROOT);
                if (!cmdEx.isEmpty() && primerToken.equals(cmdEx)) {
                    if ("!baile".equals(cmdEx)) {
                        reproducirTonoBaile.run();
                    } else {
                        reproducirTonoWow.run();
                    }
                    return;
                }
            }

            if (tts[0] == null) return;

            String c = cmdVoz[0].trim();
            if (c.isEmpty()) return;

            String msgTrim = rawMsg.trim();
            String cLower = c.toLowerCase(java.util.Locale.ROOT);
            String msgTrimLower = msgTrim.toLowerCase(java.util.Locale.ROOT);

            if (!msgTrimLower.startsWith(cLower)) return;
            if (msgTrimLower.length() > cLower.length() && !Character.isSpaceChar(msgTrimLower.charAt(cLower.length()))) {
                return;
            }

            String contenidoCrudo = msgTrim.substring(c.length()).trim();
            if (contenidoCrudo.isEmpty()) return;

            String msgLimpio = contenidoCrudo
                .replaceAll("[\\uD800-\\uDBFF][\\uDC00-\\uDFFF]", " ")
                .replaceAll("[\\u200D\\uFE0E\\uFE0F]", "")
                .replaceAll("[\\u2600-\\u27BF\\u2B50-\\u2B55\\u1F300-\\u1FAFF]", " ")
                .replaceAll("[^\\p{L}\\p{N}\\s.,!?¿¡]", " ")
                .replaceAll("\\s+", " ")
                .trim();

            if (msgLimpio.isEmpty()) return;

            String normalizado = java.text.Normalizer.normalize(msgLimpio.toLowerCase(java.util.Locale.ROOT), java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replaceAll("[^a-z0-9\\s]", " ");
            String conEspacios = " " + normalizado.replaceAll("\\s+", " ") + " ";

            for (int i = 0; i < palabrasBloqueadas.size(); i++) {
                String badRaw = palabrasBloqueadas.get(i).trim().toLowerCase(java.util.Locale.ROOT);
                String badNorm = java.text.Normalizer.normalize(badRaw, java.text.Normalizer.Form.NFD)
                    .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                    .replaceAll("[^a-z0-9\\s]", " ")
                    .trim();
                if (!badNorm.isEmpty() && conEspacios.contains(" " + badNorm + " ")) {
                    return;
                }
            }

            if (volBotPct[0] <= 0) return;

            String nombreVoz = (!usuarioLimpio.isEmpty() && !"Usuario".equalsIgnoreCase(usuarioLimpio))
                ? usuarioLimpio
                : (!rawUser.trim().isEmpty() ? rawUser.trim() : "Usuario");

            final String hablar = nombreVoz + " dice: " + msgLimpio;
            try {
                tts[0].setLanguage(new java.util.Locale("es", "MX"));
                tts[0].setPitch(1.0f);
                tts[0].setSpeechRate(velVoz[0]);
                android.os.Bundle params = new android.os.Bundle();
                params.putFloat(
                    android.speech.tts.TextToSpeech.Engine.KEY_PARAM_VOLUME,
                    Math.max(0.05f, Math.min(1f, volBotPct[0] / 100f))
                );
                int resSpeak = tts[0].speak(hablar, android.speech.tts.TextToSpeech.QUEUE_ADD, params, "v_" + System.nanoTime());
                if (resSpeak == android.speech.tts.TextToSpeech.ERROR) {
                    java.util.HashMap<String, String> mapLegacy = new java.util.HashMap<String, String>();
                    mapLegacy.put(
                        android.speech.tts.TextToSpeech.Engine.KEY_PARAM_VOLUME,
                        String.valueOf(Math.max(0.05f, Math.min(1f, volBotPct[0] / 100f)))
                    );
                    tts[0].speak(hablar, android.speech.tts.TextToSpeech.QUEUE_ADD, mapLegacy);
                }
            } catch (Exception ignored) {}
        }
    };

    final android.widget.TextView tvEstado = new android.widget.TextView(this);
    tvEstado.setText("Estado: " + estadoTexto[0]);
    tvEstado.setTextColor(0xFFFFB74D);

    final android.widget.Button btnConectar = new android.widget.Button(this);
    btnConectar.setText("Conectar al Live");

    final Runnable[] cicloEscuchaLive = new Runnable[1];
    cicloEscuchaLive[0] = new Runnable() {
        @Override
        public void run() {
            if (!conectado[0]) return;
            new Thread(new Runnable() {
                @Override
                public void run() {
                    java.net.HttpURLConnection conn = null;
                    String nuevoEstado = null;
                    try {
                        String u = BASE_URL + "/comments?after=" + ultimoId[0]
                            + "&liveId=" + java.net.URLEncoder.encode(liveId[0], "UTF-8");
                        conn = (java.net.HttpURLConnection) new java.net.URL(u).openConnection();
                        conn.setConnectTimeout(20000);
                        conn.setReadTimeout(20000);
                        int code = conn.getResponseCode();
                        if (code == 200) {
                            java.io.BufferedReader br = new java.io.BufferedReader(
                                new java.io.InputStreamReader(conn.getInputStream(), "UTF-8")
                            );
                            StringBuilder sb = new StringBuilder();
                            String line;
                            while ((line = br.readLine()) != null) sb.append(line);
                            br.close();

                            org.json.JSONObject root = new org.json.JSONObject(sb.toString());
                            boolean ttOk = root.optBoolean("connected", false);
                            String ttErr = root.optString("error", "");
                            long lastId = root.optLong("lastId", ultimoId[0]);
                            nuevoEstado = ttOk ? "En vivo: " + liveId[0]
                                : (!ttErr.isEmpty() && !"null".equalsIgnoreCase(ttErr) ? "Error TT: " + ttErr : "Sin enlace");

                            if (!listoHistorial[0]) {
                                ultimoId[0] = lastId;
                                listoHistorial[0] = true;
                            } else {
                                org.json.JSONArray arr = root.optJSONArray("comments");
                                if (arr != null) {
                                    for (int i = 0; i < arr.length(); i++) {
                                        org.json.JSONObject item = arr.getJSONObject(i);
                                        long id = item.optLong("id", ultimoId[0]);
                                        if (id > ultimoId[0]) ultimoId[0] = id;
                                        final String txt = item.optString("text", "");

                                        // Prioriza uniqueId / displayId (ej. marap300 / tocho0001)[span_5](start_span)[span_5](end_span)[span_6](start_span)[span_6](end_span)
                                        String uTmp = item.optString("uniqueId", "");
                                        if (uTmp.isEmpty() || "Usuario".equalsIgnoreCase(uTmp)) {
                                            uTmp = item.optString("displayId", "");
                                        }
                                        if (uTmp.isEmpty() || "Usuario".equalsIgnoreCase(uTmp)) {
                                            uTmp = item.optString("username", "");
                                        }
                                        if (uTmp.isEmpty() || "Usuario".equalsIgnoreCase(uTmp)) {
                                            uTmp = item.optString("nickname", "Usuario");
                                        }
                                        final String usr = uTmp;

                                        String kindTmp = item.optString("kind", "comment");
                                        boolean triggerDanceItem = item.optBoolean("triggerDance", false);

                                        int cantTap = item.optInt(
                                            "likeCount",
                                            item.optInt("tapCount", item.optInt("likes", item.optInt("taps", item.optInt("count", 1))))
                                        );
                                        if (cantTap <= 0) cantTap = 1;
                                        final int tapFinal = cantTap;

                                        int monedasGift = item.optInt(
                                            "coins",
                                            item.optInt("diamondCount", item.optInt("diamonds", item.optInt("giftCoins", 0)))
                                        );
                                        if (monedasGift < 0) monedasGift = 0;

                                        if (triggerDanceItem && "gift".equalsIgnoreCase(kindTmp)) {
                                            kindTmp = "baile";
                                        }

                                        final String kind = kindTmp;
                                        final int monedasFinal = monedasGift;

                                        String aTmp = item.optString("avatarUrl", "");
                                        if (aTmp.isEmpty()) aTmp = item.optString("avatar", "");
                                        if (aTmp.isEmpty()) aTmp = item.optString("profilePictureUrl", "");
                                        final String ava = aTmp;

                                        if (!txt.isEmpty() || !"comment".equalsIgnoreCase(kind)) {
                                            mainHandler.post(new Runnable() {
                                                @Override
                                                public void run() {
                                                    usuarioEntrante[0] = usr;
                                                    msgEntrante[0] = txt;
                                                    tipoEventoEntrante[0] = kind;
                                                    avatarUrlEntrante[0] = ava;
                                                    cantidadTapEntrante[0] = tapFinal;
                                                    monedasRegaloEntrante[0] = monedasFinal;
                                                    leerSiAplica[0].run();
                                                }
                                            });
                                        }
                                    }
                                }
                            }
                        } else {
                            nuevoEstado = "HTTP " + code;
                        }
                    } catch (Exception ex) {
                        String det = ex.getMessage();
                        nuevoEstado = ex.getClass().getSimpleName() + (det != null ? ": " + det : "");
                    } finally {
                        if (conn != null) conn.disconnect();
                        final String st = nuevoEstado;
                        if (conectado[0]) {
                            mainHandler.post(new Runnable() {
                                @Override
                                public void run() {
                                    if (!conectado[0]) return;
                                    if (st != null) {
                                        estadoTexto[0] = st;
                                        tvEstado.setText("Estado: " + estadoTexto[0]);
                                    }
                                    if (cicloEscuchaLive[0] != null) {
                                        mainHandler.postDelayed(cicloEscuchaLive[0], 2500);
                                    }
                                }
                            });
                        }
                    }
                }
            }).start();
        }
    };

    // === VENTANA 1: PRINCIPAL ===
    final android.widget.ScrollView scrollMenu = new android.widget.ScrollView(this);
    final android.widget.LinearLayout menu = new android.widget.LinearLayout(this);
    menu.setOrientation(android.widget.LinearLayout.VERTICAL);
    menu.setPadding(30, 30, 30, 30);
    menu.setBackgroundColor(0xF5181824);
    scrollMenu.addView(menu);

    final android.widget.CheckBox cb = new android.widget.CheckBox(this);
    cb.setText("Bot activo");
    cb.setTextColor(0xFFFFFFFF);
    cb.setChecked(true);
    cb.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
        @Override
        public void onCheckedChanged(android.widget.CompoundButton b, boolean checked) {
            botActivo[0] = checked;
        }
    });
    menu.addView(cb);

    final android.widget.TextView tvVolBot = new android.widget.TextView(this);
    tvVolBot.setText("Volumen del bot: " + volBotPct[0] + "%");
    tvVolBot.setTextColor(0xFFA5D6A7);
    tvVolBot.setPadding(0, 8, 0, 2);
    menu.addView(tvVolBot);

    final android.widget.SeekBar sbVolBot = new android.widget.SeekBar(this);
    sbVolBot.setMax(100);
    sbVolBot.setProgress(volBotPct[0]);
    sbVolBot.setOnSeekBarChangeListener(new android.widget.SeekBar.OnSeekBarChangeListener() {
        @Override
        public void onProgressChanged(android.widget.SeekBar seekBar, int progress, boolean fromUser) {
            volBotPct[0] = progress;
            tvVolBot.setText("Volumen del bot: " + progress + "%");
        }
        @Override
        public void onStartTrackingTouch(android.widget.SeekBar seekBar) {}
        @Override
        public void onStopTrackingTouch(android.widget.SeekBar seekBar) {}
    });
    menu.addView(sbVolBot);

    final android.widget.EditText etCmd = new android.widget.EditText(this);
    etCmd.setText(cmdVoz[0]);
    etCmd.setTextColor(0xFFFFFFFF);
    etCmd.setSingleLine(true);
    menu.addView(etCmd);

    android.widget.Button btnCmd = new android.widget.Button(this);
    btnCmd.setText("Guardar Comando");
    btnCmd.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            String c = etCmd.getText().toString().trim();
            if (!c.isEmpty()) cmdVoz[0] = c;
        }
    });
    menu.addView(btnCmd);

    android.widget.TextView tvMasComandos = new android.widget.TextView(this);
    tvMasComandos.setText("Más comandos (ej. !wow, !baile):");
    tvMasComandos.setTextColor(0xFFFFF59D);
    tvMasComandos.setPadding(0, 10, 0, 4);
    menu.addView(tvMasComandos);

    final android.widget.EditText etComandosExtra = new android.widget.EditText(this);
    etComandosExtra.setHint("Ej. !wow, !baile");
    etComandosExtra.setText(textoComandosExtra[0]);
    etComandosExtra.setTextColor(0xFFFFFFFF);
    etComandosExtra.setHintTextColor(0xFF888899);
    etComandosExtra.setSingleLine(true);
    menu.addView(etComandosExtra);

    android.widget.Button btnGuardarComandosExtra = new android.widget.Button(this);
    btnGuardarComandosExtra.setText("Guardar Más Comandos");
    btnGuardarComandosExtra.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            textoComandosExtra[0] = etComandosExtra.getText().toString();
            comandosExtra.clear();
            String[] partes = textoComandosExtra[0].split(",");
            for (int i = 0; i < partes.length; i++) {
                String limpia = partes[i].trim().toLowerCase(java.util.Locale.ROOT);
                if (!limpia.isEmpty()) {
                    if (!limpia.startsWith("!")) limpia = "!" + limpia;
                    comandosExtra.add(limpia);
                }
            }
            if (comandosExtra.isEmpty()) {
                comandosExtra.add("!wow");
                comandosExtra.add("!baile");
            }
            android.widget.Toast.makeText(
                getApplicationContext(),
                "Comandos extra: " + comandosExtra.size(),
                android.widget.Toast.LENGTH_SHORT
            ).show();
        }
    });
    menu.addView(btnGuardarComandosExtra);

    android.widget.Button btnProbarWow = new android.widget.Button(this);
    btnProbarWow.setText("Probar Comando !wow");
    btnProbarWow.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            reproducirTonoWow.run();
        }
    });
    menu.addView(btnProbarWow);

    android.widget.Button btnProbarBaile = new android.widget.Button(this);
    btnProbarBaile.setText("Probar Comando !baile");
    btnProbarBaile.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            reproducirTonoBaile.run();
        }
    });
    menu.addView(btnProbarBaile);

    android.widget.Button btnProbarInfo = new android.widget.Button(this);
    btnProbarInfo.setText("Probar Banner !info");
    btnProbarInfo.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            String keyLower = ultimoUsuarioReal[0].toLowerCase(java.util.Locale.ROOT);
            int total = tapsPorUsuario.containsKey(keyLower) ? tapsPorUsuario.get(keyLower) : 0;
            nombreInfoActual[0] = ultimoUsuarioReal[0];
            tapsInfoActual[0] = total;
            avatarInfoActual[0] = ultimoAvatarReal[0];
            dispararBannerInfo.run();
        }
    });
    menu.addView(btnProbarInfo);

    android.widget.TextView tvBloqueo = new android.widget.TextView(this);
    tvBloqueo.setText("Palabras bloqueadas extra (predeterminadas activas):");
    tvBloqueo.setTextColor(0xFFFF8A80);
    tvBloqueo.setPadding(0, 10, 0, 4);
    menu.addView(tvBloqueo);

    final android.widget.EditText etBloqueadas = new android.widget.EditText(this);
    etBloqueadas.setHint("Ej. palabra1, palabra2");
    etBloqueadas.setText(textoBloqueadasExtra[0]);
    etBloqueadas.setTextColor(0xFFFFFFFF);
    etBloqueadas.setHintTextColor(0xFF888899);
    etBloqueadas.setSingleLine(true);
    menu.addView(etBloqueadas);

    android.widget.Button btnGuardarBloqueo = new android.widget.Button(this);
    btnGuardarBloqueo.setText("Guardar Bloqueadas");
    btnGuardarBloqueo.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            textoBloqueadasExtra[0] = etBloqueadas.getText().toString();
            palabrasBloqueadas.clear();
            for (int i = 0; i < bloqueadasBase.length; i++) {
                palabrasBloqueadas.add(bloqueadasBase[i]);
            }
            String[] partes = textoBloqueadasExtra[0].split(",");
            for (int i = 0; i < partes.length; i++) {
                String limpia = partes[i].trim().toLowerCase(java.util.Locale.ROOT);
                if (!limpia.isEmpty()) {
                    palabrasBloqueadas.add(limpia);
                }
            }
            android.widget.Toast.makeText(
                getApplicationContext(),
                "Total bloqueadas: " + palabrasBloqueadas.size(),
                android.widget.Toast.LENGTH_SHORT
            ).show();
        }
    });
    menu.addView(btnGuardarBloqueo);

    final android.widget.Button btnVel = new android.widget.Button(this);
    btnVel.setText("Velocidad: 1.0x");
    btnVel.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            velVoz[0] = velVoz[0] < 1.2f ? 1.3f : (velVoz[0] > 1.2f ? 0.75f : 1.0f);
            btnVel.setText("Velocidad: " + velVoz[0] + "x");
        }
    });
    menu.addView(btnVel);

    final android.widget.TextView tvVozActual = new android.widget.TextView(this);
    tvVozActual.setText("Voz: Predeterminada");
    tvVozActual.setTextColor(0xFFB3E5FC);
    tvVozActual.setPadding(0, 8, 0, 4);
    menu.addView(tvVozActual);

    final android.widget.Button btnCambiarVoz = new android.widget.Button(this);
    btnCambiarVoz.setText("Cambiar Voz");
    btnCambiarVoz.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP
                && tts[0] != null && !listaVoces.isEmpty()) {
                indiceVoz[0] = (indiceVoz[0] + 1) % listaVoces.size();
                android.speech.tts.Voice vozElegida = listaVoces.get(indiceVoz[0]);
                tts[0].setVoice(vozElegida);
                tts[0].setPitch(1.0f);
                tts[0].setSpeechRate(velVoz[0]);
                String etiqueta = indiceVoz[0] < nombresVoces.size()
                    ? nombresVoces.get(indiceVoz[0])
                    : vozElegida.getName();
                tvVozActual.setText("Voz: " + etiqueta);
                tts[0].speak("Prueba de voz", android.speech.tts.TextToSpeech.QUEUE_FLUSH, null, "test_voz_" + System.nanoTime());
            } else {
                tvVozActual.setText("Voz: Sin voces extra en sistema");
            }
        }
    });
    menu.addView(btnCambiarVoz);

    android.widget.Button btnMasVoces = new android.widget.Button(this);
    btnMasVoces.setText("Descargar Más Voces");
    btnMasVoces.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            try {
                Intent intent = new Intent("com.android.settings.TTS_SETTINGS");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception ex) {
                try {
                    Intent installIntent = new Intent();
                    installIntent.setAction(android.speech.tts.TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA);
                    installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(installIntent);
                } catch (Exception ignored) {}
            }
        }
    });
    menu.addView(btnMasVoces);

    // === VENTANA 2: ACCIONES DE NOTIFICACIÓN Y SONIDOS (ESTILO SELECTOR 1 2 3) ===
    final android.widget.ScrollView scrollAcciones = new android.widget.ScrollView(this);
    final android.widget.LinearLayout menuAcciones = new android.widget.LinearLayout(this);
    menuAcciones.setOrientation(android.widget.LinearLayout.VERTICAL);
    menuAcciones.setPadding(24, 24, 24, 24);

    android.graphics.drawable.GradientDrawable bgPanelAcc = new android.graphics.drawable.GradientDrawable();
    bgPanelAcc.setColor(0xF8191826);
    bgPanelAcc.setCornerRadius(28f);
    bgPanelAcc.setStroke(2, 0x557C4DFF);
    menuAcciones.setBackground(bgPanelAcc);
    scrollAcciones.addView(menuAcciones);

    final android.graphics.drawable.Drawable estiloBtnActivo = new android.graphics.drawable.GradientDrawable() {{
        setColor(0xFF7C4DFF);
        setCornerRadius(16f);
    }};
    final android.graphics.drawable.Drawable estiloBtnInactivo = new android.graphics.drawable.GradientDrawable() {{
        setColor(0xFF262436);
        setCornerRadius(16f);
        setStroke(1, 0x44FFFFFF);
    }};

    android.widget.TextView tvTituloAcc = new android.widget.TextView(this);
    tvTituloAcc.setText("Config: Sonidos y Alertas");
    tvTituloAcc.setTextColor(0xFFFFFFFF);
    tvTituloAcc.setTextSize(16f);
    tvTituloAcc.setTypeface(null, android.graphics.Typeface.BOLD);
    tvTituloAcc.setPadding(0, 0, 0, 10);
    menuAcciones.addView(tvTituloAcc);

    final android.widget.CheckBox cbAnimSeguir = new android.widget.CheckBox(this);
    cbAnimSeguir.setText("Notificación al seguir ('gracias por seguirme')");
    cbAnimSeguir.setTextColor(0xFFFFFFFF);
    cbAnimSeguir.setChecked(true);
    cbAnimSeguir.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
        @Override
        public void onCheckedChanged(android.widget.CompoundButton b, boolean checked) {
            animSeguirActiva[0] = checked;
        }
    });
    menuAcciones.addView(cbAnimSeguir);

    final android.widget.CheckBox cbFollow = new android.widget.CheckBox(this);
    cbFollow.setText("Sonido al Seguirte");
    cbFollow.setTextColor(0xFFFFFFFF);
    cbFollow.setChecked(true);
    cbFollow.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
        @Override
        public void onCheckedChanged(android.widget.CompoundButton b, boolean checked) {
            sonidoFollowActivo[0] = checked;
        }
    });
    menuAcciones.addView(cbFollow);

    final android.widget.Button[] bFollow = new android.widget.Button[4];
    final Runnable refrescarFollow = new Runnable() {
        @Override
        public void run() {
            for (int i = 0; i < 4; i++) {
                if (bFollow[i] != null) {
                    bFollow[i].setBackground((slotFollow[0] == i + 1) ? estiloBtnActivo : estiloBtnInactivo);
                }
            }
        }
    };
    android.widget.LinearLayout filaFollow = new android.widget.LinearLayout(this);
    filaFollow.setOrientation(android.widget.LinearLayout.HORIZONTAL);
    String[] etFollow = new String[]{"Tono 1", "Tono 2", "Tono 3", "Equipo"};
    for (int i = 0; i < 4; i++) {
        final int idx = i + 1;
        android.widget.Button btn = new android.widget.Button(this);
        btn.setText(etFollow[i]);
        btn.setTextColor(0xFFFFFFFF);
        btn.setTextSize(11f);
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(0, 82, 1f);
        lp.setMargins(4, 4, 4, 4);
        btn.setLayoutParams(lp);
        btn.setOnClickListener(new android.view.View.OnClickListener() {
            @Override
            public void onClick(android.view.View v) {
                if (idx == 4) {
                    modoSelectorSonido[0] = 2;
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.setType("audio/*");
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(Intent.createChooser(pick, "Elegir audio Seguidor"), 9102);
                }
                slotFollow[0] = idx;
                prefs.edit().putInt("slot_follow", idx).apply();
                refrescarFollow.run();
                if (idx != 4) reproducirAlertaFollow.run();
            }
        });
        bFollow[i] = btn;
        filaFollow.addView(btn);
    }
    refrescarFollow.run();
    menuAcciones.addView(filaFollow);

    android.widget.Button btnProbarAnimSeguir = new android.widget.Button(this);
    btnProbarAnimSeguir.setText("Probar Seguidor");
    btnProbarAnimSeguir.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            nombreSeguidorActual[0] = ultimoUsuarioReal[0];
            avatarUrlActual[0] = "";
            reproducirAlertaFollow.run();
            dispararNotificacionSeguidor.run();
        }
    });
    menuAcciones.addView(btnProbarAnimSeguir);

    final android.widget.CheckBox cbRosa = new android.widget.CheckBox(this);
    cbRosa.setText("Sonido al mandar Rosa");
    cbRosa.setTextColor(0xFFFFFFFF);
    cbRosa.setChecked(true);
    cbRosa.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
        @Override
        public void onCheckedChanged(android.widget.CompoundButton b, boolean checked) {
            sonidoRosaActivo[0] = checked;
        }
    });
    menuAcciones.addView(cbRosa);

    final android.widget.Button[] bRosa = new android.widget.Button[4];
    final Runnable refrescarRosa = new Runnable() {
        @Override
        public void run() {
            for (int i = 0; i < 4; i++) {
                if (bRosa[i] != null) {
                    bRosa[i].setBackground((slotRosa[0] == i + 1) ? estiloBtnActivo : estiloBtnInactivo);
                }
            }
        }
    };
    android.widget.LinearLayout filaRosa = new android.widget.LinearLayout(this);
    filaRosa.setOrientation(android.widget.LinearLayout.HORIZONTAL);
    String[] etRosa = new String[]{"Rosa 1", "Rosa 2", "Rosa 3", "Equipo"};
    for (int i = 0; i < 4; i++) {
        final int idx = i + 1;
        android.widget.Button btn = new android.widget.Button(this);
        btn.setText(etRosa[i]);
        btn.setTextColor(0xFFFFFFFF);
        btn.setTextSize(11f);
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(0, 82, 1f);
        lp.setMargins(4, 4, 4, 4);
        btn.setLayoutParams(lp);
        btn.setOnClickListener(new android.view.View.OnClickListener() {
            @Override
            public void onClick(android.view.View v) {
                if (idx == 4) {
                    modoSelectorSonido[0] = 1;
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.setType("audio/*");
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(Intent.createChooser(pick, "Elegir audio Rosa"), 9101);
                }
                slotRosa[0] = idx;
                prefs.edit().putInt("slot_rosa", idx).apply();
                refrescarRosa.run();
                if (idx != 4) reproducirAlertaRosa.run();
            }
        });
        bRosa[i] = btn;
        filaRosa.addView(btn);
    }
    refrescarRosa.run();
    menuAcciones.addView(filaRosa);

    android.widget.Button btnProbarRosa = new android.widget.Button(this);
    btnProbarRosa.setText("Probar Sonido Rosa");
    btnProbarRosa.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            reproducirAlertaRosa.run();
        }
    });
    menuAcciones.addView(btnProbarRosa);

    final android.widget.CheckBox cbRegalo = new android.widget.CheckBox(this);
    cbRegalo.setText("Sonido al mandar Regalos");
    cbRegalo.setTextColor(0xFFFFFFFF);
    cbRegalo.setChecked(true);
    cbRegalo.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
        @Override
        public void onCheckedChanged(android.widget.CompoundButton b, boolean checked) {
            sonidoRegaloActivo[0] = checked;
        }
    });
    menuAcciones.addView(cbRegalo);

    final android.widget.Button[] bRegalo = new android.widget.Button[4];
    final Runnable refrescarRegalo = new Runnable() {
        @Override
        public void run() {
            for (int i = 0; i < 4; i++) {
                if (bRegalo[i] != null) {
                    bRegalo[i].setBackground((slotRegalo[0] == i + 1) ? estiloBtnActivo : estiloBtnInactivo);
                }
            }
        }
    };
    android.widget.LinearLayout filaRegalo = new android.widget.LinearLayout(this);
    filaRegalo.setOrientation(android.widget.LinearLayout.HORIZONTAL);
    String[] etRegalo = new String[]{"Gift 1", "Gift 2", "Gift 3", "Equipo"};
    for (int i = 0; i < 4; i++) {
        final int idx = i + 1;
        android.widget.Button btn = new android.widget.Button(this);
        btn.setText(etRegalo[i]);
        btn.setTextColor(0xFFFFFFFF);
        btn.setTextSize(11f);
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(0, 82, 1f);
        lp.setMargins(4, 4, 4, 4);
        btn.setLayoutParams(lp);
        btn.setOnClickListener(new android.view.View.OnClickListener() {
            @Override
            public void onClick(android.view.View v) {
                if (idx == 4) {
                    modoSelectorSonido[0] = 3;
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.setType("audio/*");
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(Intent.createChooser(pick, "Elegir audio Regalos"), 9103);
                }
                slotRegalo[0] = idx;
                prefs.edit().putInt("slot_regalo", idx).apply();
                refrescarRegalo.run();
                if (idx != 4) reproducirAlertaRegalo.run();
            }
        });
        bRegalo[i] = btn;
        filaRegalo.addView(btn);
    }
    refrescarRegalo.run();
    menuAcciones.addView(filaRegalo);

    android.widget.Button btnProbarRegalo = new android.widget.Button(this);
    btnProbarRegalo.setText("Probar Sonido Regalos");
    btnProbarRegalo.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            reproducirAlertaRegalo.run();
        }
    });
    menuAcciones.addView(btnProbarRegalo);

    final android.widget.CheckBox cbAlerta = new android.widget.CheckBox(this);
    cbAlerta.setText("Sonido en Alertas (!wow)");
    cbAlerta.setTextColor(0xFFFFFFFF);
    cbAlerta.setChecked(true);
    cbAlerta.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
        @Override
        public void onCheckedChanged(android.widget.CompoundButton b, boolean checked) {
            sonidoAlertaActivo[0] = checked;
        }
    });
    menuAcciones.addView(cbAlerta);

    final android.widget.Button[] bAlerta = new android.widget.Button[4];
    final Runnable refrescarAlerta = new Runnable() {
        @Override
        public void run() {
            for (int i = 0; i < 4; i++) {
                if (bAlerta[i] != null) {
                    bAlerta[i].setBackground((slotAlerta[0] == i + 1) ? estiloBtnActivo : estiloBtnInactivo);
                }
            }
        }
    };
    android.widget.LinearLayout filaAlerta = new android.widget.LinearLayout(this);
    filaAlerta.setOrientation(android.widget.LinearLayout.HORIZONTAL);
    String[] etAlerta = new String[]{"Alerta 1", "Alerta 2", "Alerta 3", "Equipo"};
    for (int i = 0; i < 4; i++) {
        final int idx = i + 1;
        android.widget.Button btn = new android.widget.Button(this);
        btn.setText(etAlerta[i]);
        btn.setTextColor(0xFFFFFFFF);
        btn.setTextSize(11f);
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(0, 82, 1f);
        lp.setMargins(4, 4, 4, 4);
        btn.setLayoutParams(lp);
        btn.setOnClickListener(new android.view.View.OnClickListener() {
            @Override
            public void onClick(android.view.View v) {
                if (idx == 4) {
                    modoSelectorSonido[0] = 4;
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.setType("audio/*");
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(Intent.createChooser(pick, "Elegir audio Alerta"), 9104);
                }
                slotAlerta[0] = idx;
                prefs.edit().putInt("slot_alerta", idx).apply();
                refrescarAlerta.run();
                if (idx != 4) reproducirTonoWow.run();
            }
        });
        bAlerta[i] = btn;
        filaAlerta.addView(btn);
    }
    refrescarAlerta.run();
    menuAcciones.addView(filaAlerta);

    android.widget.Button btnProbarAlerta = new android.widget.Button(this);
    btnProbarAlerta.setText("Probar Sonido Alerta (!wow)");
    btnProbarAlerta.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            reproducirTonoWow.run();
        }
    });
    menuAcciones.addView(btnProbarAlerta);

    final android.widget.CheckBox cbBaile = new android.widget.CheckBox(this);
    cbBaile.setText("Sonido en !baile / Capibara / >30 monedas");
    cbBaile.setTextColor(0xFFFFFFFF);
    cbBaile.setChecked(true);
    cbBaile.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
        @Override
        public void onCheckedChanged(android.widget.CompoundButton b, boolean checked) {
            sonidoBaileActivo[0] = checked;
        }
    });
    menuAcciones.addView(cbBaile);

    final android.widget.Button[] bBaile = new android.widget.Button[4];
    final Runnable refrescarBaile = new Runnable() {
        @Override
        public void run() {
            for (int i = 0; i < 4; i++) {
                if (bBaile[i] != null) {
                    bBaile[i].setBackground((slotBaile[0] == i + 1) ? estiloBtnActivo : estiloBtnInactivo);
                }
            }
        }
    };
    android.widget.LinearLayout filaBaile = new android.widget.LinearLayout(this);
    filaBaile.setOrientation(android.widget.LinearLayout.HORIZONTAL);
    String[] etBaile = new String[]{"Baile 1", "Baile 2", "Baile 3", "Equipo"};
    for (int i = 0; i < 4; i++) {
        final int idx = i + 1;
        android.widget.Button btn = new android.widget.Button(this);
        btn.setText(etBaile[i]);
        btn.setTextColor(0xFFFFFFFF);
        btn.setTextSize(11f);
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(0, 82, 1f);
        lp.setMargins(4, 4, 4, 4);
        btn.setLayoutParams(lp);
        btn.setOnClickListener(new android.view.View.OnClickListener() {
            @Override
            public void onClick(android.view.View v) {
                if (idx == 4) {
                    modoSelectorSonido[0] = 5;
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.setType("audio/*");
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(Intent.createChooser(pick, "Elegir audio Baile"), 9105);
                }
                slotBaile[0] = idx;
                prefs.edit().putInt("slot_baile", idx).apply();
                refrescarBaile.run();
                if (idx != 4) reproducirTonoBaile.run();
            }
        });
        bBaile[i] = btn;
        filaBaile.addView(btn);
    }
    refrescarBaile.run();
    menuAcciones.addView(filaBaile);

    android.widget.Button btnProbarBaileAcc = new android.widget.Button(this);
    btnProbarBaileAcc.setText("Probar Sonido !baile");
    btnProbarBaileAcc.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            reproducirTonoBaile.run();
        }
    });
    menuAcciones.addView(btnProbarBaileAcc);

    final android.view.WindowManager.LayoutParams pMenu = new android.view.WindowManager.LayoutParams(
        720,
        980,
        android.view.WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        android.view.WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
        android.graphics.PixelFormat.TRANSLUCENT
    );
    pMenu.gravity = android.view.Gravity.CENTER;

    final boolean[] abierto = new boolean[]{false};
    final boolean[] accionesAbiertas = new boolean[]{false};

    android.widget.Button btnAbrirAcciones = new android.widget.Button(this);
    btnAbrirAcciones.setText("Ventana Acciones / Sonidos");
    btnAbrirAcciones.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            if (!accionesAbiertas[0]) {
                try { wm.removeView(scrollMenu); } catch (Exception ignored) {}
                abierto[0] = false;
                try { wm.addView(scrollAcciones, pMenu); } catch (Exception ignored) {}
                accionesAbiertas[0] = true;
            }
        }
    });
    menu.addView(btnAbrirAcciones);

    android.widget.Button btnCerrarAcciones = new android.widget.Button(this);
    btnCerrarAcciones.setText("Volver al Menú Principal");
    btnCerrarAcciones.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            if (accionesAbiertas[0]) {
                try { wm.removeView(scrollAcciones); } catch (Exception ignored) {}
                accionesAbiertas[0] = false;
            }
            if (!abierto[0]) {
                try { wm.addView(scrollMenu, pMenu); } catch (Exception ignored) {}
                abierto[0] = true;
            }
        }
    });
    menuAcciones.addView(btnCerrarAcciones);

    final android.widget.EditText etLive = new android.widget.EditText(this);
    etLive.setHint("ID del Live");
    etLive.setTextColor(0xFFFFFFFF);
    etLive.setHintTextColor(0xFF888899);
    etLive.setSingleLine(true);
    menu.addView(etLive);

    menu.addView(tvEstado);

    btnConectar.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            if (!conectado[0]) {
                String id = etLive.getText().toString().trim();
                if (id.isEmpty()) return;
                liveId[0] = id;
                listoHistorial[0] = false;
                conectado[0] = true;
                estadoTexto[0] = "Conectando...";
                tvEstado.setText("Estado: " + estadoTexto[0]);
                btnConectar.setText("Desconectar");
                if (cicloEscuchaLive[0] != null) mainHandler.post(cicloEscuchaLive[0]);
            } else {
                conectado[0] = false;
                if (cicloEscuchaLive[0] != null) mainHandler.removeCallbacks(cicloEscuchaLive[0]);
                estadoTexto[0] = "Desconectado";
                tvEstado.setText("Estado: " + estadoTexto[0]);
                btnConectar.setText("Conectar al Live");
            }
        }
    });
    menu.addView(btnConectar);

    android.widget.Button btnCerrarMenu = new android.widget.Button(this);
    btnCerrarMenu.setText("Ocultar");
    btnCerrarMenu.setOnClickListener(new android.view.View.OnClickListener() {
        @Override
        public void onClick(android.view.View v) {
            if (abierto[0]) {
                try { wm.removeView(scrollMenu); } catch (Exception ignored) {}
                abierto[0] = false;
            }
        }
    });
    menu.addView(btnCerrarMenu);

    final android.widget.ImageView btnFlotante = new android.widget.ImageView(this);
    int resId = getResources().getIdentifier("tocho1", "drawable", getPackageName());
    if (resId != 0) btnFlotante.setImageResource(resId);

    final android.view.WindowManager.LayoutParams pBtn = new android.view.WindowManager.LayoutParams(
        120, 120,
        android.view.WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
        android.graphics.PixelFormat.TRANSLUCENT
    );
    pBtn.gravity = android.view.Gravity.TOP | android.view.Gravity.START;
    pBtn.x = 100;
    pBtn.y = 300;

    final int[] ini = new int[2];
    final float[] toc = new float[2];
    final boolean[] movido = new boolean[]{false};
    btnFlotante.setOnTouchListener(new android.view.View.OnTouchListener() {
        @Override
        public boolean onTouch(android.view.View v, android.view.MotionEvent e) {
            switch (e.getAction()) {
                case android.view.MotionEvent.ACTION_DOWN:
                    ini[0] = pBtn.x; ini[1] = pBtn.y;
                    toc[0] = e.getRawX(); toc[1] = e.getRawY();
                    movido[0] = false;
                    return true;
                case android.view.MotionEvent.ACTION_MOVE:
                    int dx = (int) (e.getRawX() - toc[0]);
                    int dy = (int) (e.getRawY() - toc[1]);
                    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
                        movido[0] = true;
                        pBtn.x = Math.max(0, ini[0] + dx);
                        pBtn.y = Math.max(0, ini[1] + dy);
                        wm.updateViewLayout(btnFlotante, pBtn);
                    }
                    return true;
                case android.view.MotionEvent.ACTION_UP:
                    if (!movido[0]) {
                        if (accionesAbiertas[0]) {
                            try { wm.removeView(scrollAcciones); } catch (Exception ignored) {}
                            accionesAbiertas[0] = false;
                        } else if (!abierto[0]) {
                            wm.addView(scrollMenu, pMenu);
                            abierto[0] = true;
                        } else {
                            try { wm.removeView(scrollMenu); } catch (Exception ignored) {}
                            abierto[0] = false;
                        }
                    }
                    return true;
            }
            return false;
        }
    });

    wm.addView(btnFlotante, pBtn);
} catch (Exception e) {
    e.printStackTrace();
}
