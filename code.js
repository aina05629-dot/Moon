/* ============================================================
   STANDOFF 2 CHEAT — Frida
   ESP + AimBot + TriggerBot
   ============================================================ */

// ==================== КОНФИГ ====================
var CONFIG = {
    // --- ESP ---
    ESP: {
        enabled: true,
        box: true,           // рамка вокруг игрока
        name: true,          // ник
        health: true,        // полоска ХП
        distance: true,      // дистанция
        skeleton: false,     // скелет (требует доп. смещения)
        teamColor: { r: 0, g: 255, b: 0 },   // свои — зелёные
        enemyColor: { r: 255, g: 0, b: 0 },  // враги — красные
        lineWidth: 2,
        fontSize: 14
    },

    // --- AIMBOT ---
    AIM: {
        enabled: true,
        fov: 90,             // радиус захвата в градусах
        smoothing: 0.15,     // плавность (0 = мгновенно, 1 = медленно)
        bone: 0,             // 0 = голова, 1 = грудь, 2 = живот
        autoFire: false,     // стрелять при захвате
        priority: "closest"  // "closest" | "lowestHP" | "closestToCrosshair"
    },

    // --- TRIGGERBOT ---
    TRIGGER: {
        enabled: true,
        fov: 30,             // радиус срабатывания
        delay: 0,            // задержка перед выстрелом (мс)
        autoRelease: true    // отпускать кнопку после выстрела
    },

    // --- СМЕЩЕНИЯ (обновляй под свою версию игры!) ---
    OFFSETS: {
        basePlayer: 0x0,     // BasePlayer
        player: 0x0,         // Player (наследник BasePlayer)
        health: 0x0,         // m_Health (float)
        position: 0x0,       // m_Position (Vector3)
        name: 0x0,           // m_Name (string)
        team: 0x0,           // m_Team (int)
        camera: 0x0,         // Camera.main
        worldToScreen: 0x0   // Camera.WorldToScreenPoint
    }
};

// ==================== IL2CPP HELPERS ====================
var il2cpp = null;

function initIl2cpp() {
    var libil2cpp = Process.findModuleByName("libil2cpp.so");
    if (!libil2cpp) {
        console.log("[!] libil2cpp.so не найден");
        return false;
    }

    il2cpp = {
        base: libil2cpp.base,
        size: libil2cpp.size,
        // Ищем классы через il2cpp API
        get_class: function(name) {
            var il2cpp_class_from_name = Module.findExportByName("libil2cpp.so", "il2cpp_class_from_name");
            if (!il2cpp_class_from_name) return null;
            var global_ns = Memory.allocUtf8String("");
            var class_name = Memory.allocUtf8String(name);
            return new NativeFunction(il2cpp_class_from_name, 'pointer', ['pointer', 'pointer', 'pointer'])(global_ns, global_ns, class_name);
        },
        get_field_offset: function(klass, fieldName) {
            var il2cpp_field_get_offset = Module.findExportByName("libil2cpp.so", "il2cpp_field_get_offset");
            if (!il2cpp_field_get_offset) return 0;
            var field = this.get_field(klass, fieldName);
            if (!field) return 0;
            return new NativeFunction(il2cpp_field_get_offset, 'int', ['pointer'])(field);
        },
        get_field: function(klass, fieldName) {
            var il2cpp_class_get_field_from_name = Module.findExportByName("libil2cpp.so", "il2cpp_class_get_field_from_name");
            if (!il2cpp_class_get_field_from_name) return null;
            var name = Memory.allocUtf8String(fieldName);
            return new NativeFunction(il2cpp_class_get_field_from_name, 'pointer', ['pointer', 'pointer'])(klass, name);
        },
        get_method: function(klass, methodName) {
            var il2cpp_class_get_method_from_name = Module.findExportByName("libil2cpp.so", "il2cpp_class_get_method_from_name");
            if (!il2cpp_class_get_method_from_name) return null;
            var name = Memory.allocUtf8String(methodName);
            return new NativeFunction(il2cpp_class_get_method_from_name, 'pointer', ['pointer', 'pointer', 'int'])(klass, name, 0);
        },
        invoke: function(method, thisArg, args) {
            var il2cpp_runtime_invoke = Module.findExportByName("libil2cpp.so", "il2cpp_runtime_invoke");
            if (!il2cpp_runtime_invoke) return null;
            var exc = Memory.alloc(8);
            return new NativeFunction(il2cpp_runtime_invoke, 'pointer', ['pointer', 'pointer', 'pointer', 'pointer'])(method, thisArg, args, exc);
        },
        string_from_ptr: function(ptr) {
            if (ptr.isNull()) return "";
            var il2cpp_string_chars = Module.findExportByName("libil2cpp.so", "il2cpp_string_chars");
            if (!il2cpp_string_chars) return "";
            var chars = new NativeFunction(il2cpp_string_chars, 'pointer', ['pointer'])(ptr);
            return chars.isNull() ? "" : chars.readUtf8String();
        }
    };

    // Автопоиск смещений
    autoFindOffsets();
    return true;
}

function autoFindOffsets() {
    var BasePlayer = il2cpp.get_class("BasePlayer");
    var Player = il2cpp.get_class("Player");
    var Camera = il2cpp.get_class("Camera");

    if (BasePlayer) {
        CONFIG.OFFSETS.basePlayer = il2cpp.get_field_offset(BasePlayer, "m_Health");
        CONFIG.OFFSETS.health = il2cpp.get_field_offset(BasePlayer, "m_Health");
        CONFIG.OFFSETS.position = il2cpp.get_field_offset(BasePlayer, "m_Position");
        CONFIG.OFFSETS.name = il2cpp.get_field_offset(BasePlayer, "m_Name");
        CONFIG.OFFSETS.team = il2cpp.get_field_offset(BasePlayer, "m_Team");
        console.log("[+] BasePlayer найден");
    }

    if (Player) {
        CONFIG.OFFSETS.player = il2cpp.get_field_offset(Player, "m_Health");
        console.log("[+] Player найден");
    }

    if (Camera) {
        CONFIG.OFFSETS.camera = il2cpp.get_field_offset(Camera, "m_Main");
        CONFIG.OFFSETS.worldToScreen = il2cpp.get_field_offset(Camera, "m_WorldToScreenPoint");
        console.log("[+] Camera найден");
    }

    // Если смещения не найдены — попробуй альтернативные имена
    if (CONFIG.OFFSETS.health === 0 && BasePlayer) {
        CONFIG.OFFSETS.health = il2cpp.get_field_offset(BasePlayer, "health");
    }
    if (CONFIG.OFFSETS.position === 0 && BasePlayer) {
        CONFIG.OFFSETS.position = il2cpp.get_field_offset(BasePlayer, "position");
    }
}

// ==================== ESP ====================
var guiStyle = null;

function initGUI() {
    var GUI = il2cpp.get_class("GUI");
    var GUIStyle = il2cpp.get_class("GUIStyle");
    if (GUI && GUIStyle) {
        guiStyle = il2cpp.invoke(il2cpp.get_method(GUIStyle, ".ctor"), GUIStyle, []);
    }
}

function drawBox(x, y, w, h, color) {
    var GUI = il2cpp.get_class("GUI");
    var Rect = il2cpp.get_class("Rect");
    var Color = il2cpp.get_class("Color");

    if (!GUI || !Rect || !Color) return;

    var rect = il2cpp.invoke(il2cpp.get_method(Rect, ".ctor"), Rect, [
        il2cpp.invoke(il2cpp.get_method(Color, ".ctor"), Color, [
            il2cpp.invoke(il2cpp.get_method(Color, "op_Implicit"), Color, [Memory.alloc(4)])
        ])
    ]);

    // Упрощённый рендер через GUI.Box
    var boxMethod = il2cpp.get_method(GUI, "Box");
    if (boxMethod) {
        var args = Memory.alloc(32);
        args.writePointer(rect);
        args.add(8).writePointer(guiStyle || Memory.alloc(8));
        args.add(16).writePointer(Memory.allocUtf8String(""));
        il2cpp.invoke(boxMethod, GUI, args);
    }
}

function drawText(x, y, text, color) {
    var GUI = il2cpp.get_class("GUI");
    var Rect = il2cpp.get_class("Rect");
    var Color = il2cpp.get_class("Color");

    if (!GUI || !Rect || !Color) return;

    var rect = il2cpp.invoke(il2cpp.get_method(Rect, ".ctor"), Rect, [
        Memory.alloc(8), Memory.alloc(8), Memory.alloc(8), Memory.alloc(8)
    ]);

    var labelMethod = il2cpp.get_method(GUI, "Label");
    if (labelMethod) {
        var args = Memory.alloc(32);
        args.writePointer(rect);
        args.add(8).writePointer(guiStyle || Memory.alloc(8));
        args.add(16).writePointer(Memory.allocUtf8String(text));
        il2cpp.invoke(labelMethod, GUI, args);
    }
}

function worldToScreen(worldPos) {
    var Camera = il2cpp.get_class("Camera");
    var mainCam = il2cpp.invoke(il2cpp.get_method(Camera, "get_main"), Camera, []);
    if (!mainCam) return null;

    var w2s = il2cpp.get_method(Camera, "WorldToScreenPoint");
    if (!w2s) return null;

    var args = Memory.alloc(16);
    args.writePointer(worldPos);
    args.add(8).writePointer(Memory.alloc(8)); // Vector3 out

    var result = il2cpp.invoke(w2s, mainCam, args);
    return result;
}

function renderESP() {
    if (!CONFIG.ESP.enabled) return;

    var BasePlayer = il2cpp.get_class("BasePlayer");
    if (!BasePlayer) return;

    // Получаем список всех игроков
    var players = getPlayers();
    if (!players || players.length === 0) return;

    var myTeam = getMyTeam();

    for (var i = 0; i < players.length; i++) {
        var player = players[i];
        if (!player || player.isNull()) continue;

        var team = player.add(CONFIG.OFFSETS.team).readS32();
        var health = player.add(CONFIG.OFFSETS.health).readF32();
        var pos = player.add(CONFIG.OFFSETS.position);
        var name = il2cpp.string_from_ptr(player.add(CONFIG.OFFSETS.name));

        if (health <= 0) continue;

        var isEnemy = (team !== myTeam);
        var color = isEnemy ? CONFIG.ESP.enemyColor : CONFIG.ESP.teamColor;

        var screenPos = worldToScreen(pos);
        if (!screenPos) continue;

        var sx = screenPos.readF32();
        var sy = screenPos.add(4).readF32();
        var sz = screenPos.add(8).readF32();

        if (sz <= 0) continue; // за камерой

        // Рисуем
        if (CONFIG.ESP.box) {
            var boxSize = 100 / sz; // масштаб от дистанции
            drawBox(sx - boxSize/2, sy - boxSize, boxSize, boxSize * 2, color);
        }

        if (CONFIG.ESP.name && name) {
            drawText(sx - 30, sy - boxSize - 20, name, color);
        }

        if (CONFIG.ESP.health) {
            drawText(sx - 20, sy + boxSize + 5, "HP: " + Math.round(health), color);
        }

        if (CONFIG.ESP.distance) {
            var dist = Math.round(sz * 10) / 10;
            drawText(sx - 20, sy + boxSize + 20, dist + "m", color);
        }
    }
}

// ==================== AIMBOT ====================
var aimTarget = null;
var aimAngleX = 0;
var aimAngleY = 0;

function getPlayers() {
    var BasePlayer = il2cpp.get_class("BasePlayer");
    if (!BasePlayer) return [];

    // Ищем через GameManager или статический список
    var GameManager = il2cpp.get_class("GameManager");
    if (GameManager) {
        var instance = il2cpp.invoke(il2cpp.get_method(GameManager, "get_instance"), GameManager, []);
        if (instance) {
            var playersField = il2cpp.get_field(GameManager, "m_Players");
            if (playersField) {
                var playersList = instance.add(il2cpp.get_field_offset(GameManager, "m_Players")).readPointer();
                if (playersList) {
                    var count = playersList.add(0x18).readS32(); // m_Count
                    var items = playersList.add(0x20).readPointer(); // m_Items
                    var result = [];
                    for (var i = 0; i < count; i++) {
                        result.push(items.add(i * 8).readPointer());
                    }
                    return result;
                }
            }
        }
    }
    return [];
}

function getMyTeam() {
    var players = getPlayers();
    var Camera = il2cpp.get_class("Camera");
    var mainCam = il2cpp.invoke(il2cpp.get_method(Camera, "get_main"), Camera, []);
    if (!mainCam) return -1;

    // Ищем игрока, которому принадлежит камера
    for (var i = 0; i < players.length; i++) {
        var player = players[i];
        if (!player) continue;
        var camField = player.add(0x0).readPointer(); // m_Camera
        if (camField && camField.equals(mainCam)) {
            return player.add(CONFIG.OFFSETS.team).readS32();
        }
    }
    return -1;
}

function updateAimBot() {
    if (!CONFIG.AIM.enabled) return;

    var players = getPlayers();
    var myTeam = getMyTeam();
    var bestTarget = null;
    var bestDist = Infinity;

    for (var i = 0; i < players.length; i++) {
        var player = players[i];
        if (!player) continue;

        var team = player.add(CONFIG.OFFSETS.team).readS32();
        var health = player.add(CONFIG.OFFSETS.health).readF32();

        if (team === myTeam || health <= 0) continue;

        var pos = player.add(CONFIG.OFFSETS.position);
        var screenPos = worldToScreen(pos);
        if (!screenPos) continue;

        var sx = screenPos.readF32();
        var sy = screenPos.add(4).readF32();

        // Проверяем FOV
        var screenCenter = { x: 540, y: 960 }; // центр экрана (подгони под разрешение)
        var dx = sx - screenCenter.x;
        var dy = sy - screenCenter.y;
        var dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < bestDist) {
            bestDist = dist;
            bestTarget = { player: player, screenX: sx, screenY: sy, dist: dist };
        }
    }

    if (bestTarget && bestDist < CONFIG.AIM.fov * 10) { // грубая конвертация FOV → пиксели
        aimTarget = bestTarget;

        // Плавно наводим камеру
        var targetX = (bestTarget.screenX - 540) * CONFIG.AIM.smoothing;
        var targetY = (bestTarget.screenY - 960) * CONFIG.AIM.smoothing;

        aimAngleX += targetX * 0.1;
        aimAngleY += targetY * 0.1;

        // Подменяем ввод
        injectTouch(aimAngleX, aimAngleY);
    } else {
        aimTarget = null;
    }
}

function injectTouch(dx, dy) {
    // Эмуляция тача для наведения
    var Input = il2cpp.get_class("Input");
    if (!Input) return;

    var touchMethod = il2cpp.get_method(Input, "SetTouchPosition");
    if (touchMethod) {
        var args = Memory.alloc(16);
        args.writeFloat(dx);
        args.add(4).writeFloat(dy);
        il2cpp.invoke(touchMethod, Input, args);
    }
}

// ==================== TRIGGERBOT ====================
var triggerActive = false;
var triggerTimer = 0;

function updateTriggerBot() {
    if (!CONFIG.TRIGGER.enabled) return;

    var players = getPlayers();
    var myTeam = getMyTeam();

    for (var i = 0; i < players.length; i++) {
        var player = players[i];
        if (!player) continue;

        var team = player.add(CONFIG.OFFSETS.team).readS32();
        var health = player.add(CONFIG.OFFSETS.health).readF32();

        if (team === myTeam || health <= 0) continue;

        var pos = player.add(CONFIG.OFFSETS.position);
        var screenPos = worldToScreen(pos);
        if (!screenPos) continue;

        var sx = screenPos.readF32();
        var sy = screenPos.add(4).readF32();

        var screenCenter = { x: 540, y: 960 };
        var dx = sx - screenCenter.x;
        var dy = sy - screenCenter.y;
        var dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < CONFIG.TRIGGER.fov * 5) {
            if (!triggerActive) {
                triggerActive = true;
                triggerTimer = Date.now();
            }

            if (Date.now() - triggerTimer >= CONFIG.TRIGGER.delay) {
                fireWeapon();
            }
        } else {
            triggerActive = false;
        }
    }
}

function fireWeapon() {
    var Input = il2cpp.get_class("Input");
    if (!Input) return;

    var fireMethod = il2cpp.get_method(Input, "GetMouseButton");
    if (fireMethod) {
        var args = Memory.alloc(8);
        args.writeS32(0); // левая кнопка мыши
        il2cpp.invoke(fireMethod, Input, args);
    }
}

// ==================== MAIN LOOP ====================
function main() {
    console.log("[*] Standoff 2 Cheat — запуск");

    if (!initIl2cpp()) {
        console.log("[!] Не удалось инициализировать IL2CPP");
        return;
    }

    initGUI();

    // Хук на Update для ESP и ботов
    var MonoBehaviour = il2cpp.get_class("MonoBehaviour");
    var updateMethod = il2cpp.get_method(MonoBehaviour, "Update");

    if (updateMethod) {
        Interceptor.attach(updateMethod, {
            onEnter: function(args) {
                renderESP();
                updateAimBot();
                updateTriggerBot();
            }
        });
        console.log("[+] Update хук установлен");
    }

    console.log("[+] Чит активен");
    console.log("[+] ESP: " + (CONFIG.ESP.enabled ? "ON" : "OFF"));
    console.log("[+] AimBot: " + (CONFIG.AIM.enabled ? "ON" : "OFF"));
    console.log("[+] TriggerBot: " + (CONFIG.TRIGGER.enabled ? "ON" : "OFF"));
}

setTimeout(main, 2000);
