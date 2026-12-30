@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.checkon.app

import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.WindowCompat
import androidx.compose.ui.text.font.FontWeight
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.checkon.app.ui.AppViewModel
import com.checkon.app.ui.BOTTOM_TABS
import com.checkon.app.ui.BreathLock
import com.checkon.app.ui.BottomTabs
import com.checkon.app.ui.ScheduleScreen
import com.checkon.app.ui.CheckOnTheme
import com.checkon.app.ui.DamageScreen
import com.checkon.app.ui.DoneScreen
import com.checkon.app.ui.FuelScreen
import com.checkon.app.ui.HistoryDetailScreen
import com.checkon.app.ui.HistoryScreen
import com.checkon.app.ui.HomeScreen
import com.checkon.app.ui.InspectionScreen
import com.checkon.app.ui.RouteScreen
import com.checkon.app.ui.TeamScreen
import com.checkon.app.ui.TeamDriverScreen
import com.checkon.app.ui.ManagerScreen
import com.checkon.app.ui.ManagerNcListScreen
import com.checkon.app.ui.ManagerNcScreen
import com.checkon.app.ui.ManagerExtraShiftsScreen
import com.checkon.app.ui.ManagerScheduleScreen
import com.checkon.app.ui.ScheduleToolsScreen
import com.checkon.app.ui.SchedulePlanScreen
import com.checkon.app.ui.MaintenancePlansScreen
import com.checkon.app.ui.VehicleAdminScreen
import com.checkon.app.ui.VehicleFormScreen
import com.checkon.app.ui.EmployeeFormScreen
import com.checkon.app.ui.ManagerFleetScreen
import com.checkon.app.ui.ManagerDayScreen
import com.checkon.app.ui.ManagerInspectionScreen
import com.checkon.app.ui.ManagerFuelScreen
import com.checkon.app.ui.ManagerInspectionsScreen
import com.checkon.app.ui.ManagerRoutesScreen
import com.checkon.app.ui.ManagerExpirationsScreen
import com.checkon.app.ui.ManagerVehicleScreen
import com.checkon.app.ui.ManagerPerformanceScreen
import com.checkon.app.ui.ManagerRatingsScreen
import com.checkon.app.ui.ManagerMaintenanceScreen
import com.checkon.app.ui.ManagerSuggestionsScreen
import com.checkon.app.ui.ManagerPeopleScreen
import com.checkon.app.ui.ManagerVehicleKmScreen
import com.checkon.app.ui.MANAGER_TABS
import com.checkon.app.data.ManagerRules
import com.checkon.app.ui.LoginScreen
import com.checkon.app.ui.BreathScreen
import com.checkon.app.ui.ChangePasswordScreen
import com.checkon.app.ui.Palette
import com.checkon.app.ui.QueueScreen
import com.checkon.app.ui.ThemeButton
import com.checkon.app.ui.VehicleScreen
import com.checkon.app.ui.VehiclesScreen
import kotlinx.coroutines.launch
import com.checkon.app.ui.ManagerDrawer
import androidx.compose.material.icons.filled.Menu

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        // Antes do super.onCreate: mostra a tela de abertura e depois troca para o tema do app.
        val splash = installSplashScreen()
        // Android 12+: segura a abertura até a animação do logo terminar (no máximo 1,35 s, só ao abrir o app).
        val openedAt = SystemClock.uptimeMillis()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            splash.setKeepOnScreenCondition { SystemClock.uptimeMillis() - openedAt < SPLASH_ANIMATION_MS }
        }
        super.onCreate(savedInstanceState)
        // Ao voltar para o app: atualiza os dados e envia a fila.
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) { vm.catchUp() }
        }
        setContent {
            val themeMode by vm.themeSettings.mode.collectAsState()
            val dark = themeMode.isDark(isSystemInDarkTheme())
            CheckOnTheme(dark = dark) {
                SystemBars(dark)
                val session by vm.session.collectAsState()
                when {
                    session == null -> LoginScreen(vm)
                    // Senha provisória (supervisor, gestor, TST): define a senha definitiva antes de usar o app.
                    session?.user?.mustChangePassword == true -> ChangePasswordScreen(vm)
                    else -> AppNavigation(vm)
                }
            }
        }
    }
}

/** Duração da animação do logo na abertura (res/drawable/ic_logo_animated.xml). */
private const val SPLASH_ANIMATION_MS = 1350L

private val TITLES = mapOf(
    "home" to "CHECK-ON",
    "vehicles" to "Escolher veículo",
    "vehicle/{id}" to "Veículo",
    "inspection/{vehicleId}/{templateId}" to "Inspeção",
    "done/{clientId}" to "Inspeção concluída",
    "queue" to "Envios",
    "route" to "Rota",
    "history" to "Meu histórico",
    "history/{id}" to "Inspeção",
    "damage" to "Relatar avaria",
    "fuel" to "Abastecimento",
    "breath" to "Bafômetro",
    "team" to "Equipe de hoje",
    "team/{id}" to "Motorista",
    "gestao" to "Painel de gerência",
    "gestao/ncs" to "Não conformidades",
    "gestao/nc/{id}" to "Não conformidade",
    "gestao/extras" to "Trabalho fora da escala",
    "gestao/escala" to "Escala da equipe",
    "gestao/frota" to "Frota",
    "gestao/dia" to "Movimento do dia",
    "gestao/inspecao/{id}" to "Inspeção",
    "gestao/inspecoes" to "Inspeções",
    "gestao/rotas" to "Rotas",
    "gestao/abastecimentos" to "Abastecimentos",
    "gestao/vencimentos" to "Vencimentos",
    "gestao/veiculo/{id}" to "Veículo",
    "gestao/desempenho" to "Desempenho da equipe",
    "gestao/avaliacoes" to "Avaliações dos passageiros",
    "gestao/manutencao" to "Manutenção",
    "gestao/sugestoes" to "Sugestões dos passageiros",
    "gestao/colaboradores" to "Colaboradores",
    "gestao/km-veiculos" to "Km por veículo",
    "gestao/senha" to "Trocar senha",
    "gestao/colaborador/{id}" to "Cadastro do colaborador",
    "gestao/veiculos" to "Cadastro de veículos",
    "gestao/veiculo-cadastro/{id}" to "Cadastro do veículo",
    "gestao/escala/ferramentas" to "Escala do mês",
    "gestao/escala/gerar/{month}" to "Gerar escala",
    "gestao/manutencao/planos" to "Planos de manutenção",
    "schedule" to "Minha escala",
)

@Composable
private fun AppNavigation(vm: AppViewModel) {
    val nav = rememberNavController()
    // Android 13+: pede uma vez a permissão dos avisos (rota esquecida, checklist pendente, NCs). Negar não trava nada.
    val notificationPermission = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestPermission(),
    ) { }
    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notificationPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        }
    }
    val backDispatcher = LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    val sessionNow by vm.session.collectAsState()
    // Supervisor, gestor, administrador e TST abrem no painel de gerência; o motorista, na tela inicial de sempre.
    val manager = ManagerRules.isManager(sessionNow?.user?.role)
    val root = if (manager) "gestao" else "home"
    val canGoBack = route != null && route != root && !route.startsWith("done")
    // Aba Escala do colaborador só quando o gestor lançou a escala do mês no app.
    val bootstrapNow by vm.bootstrap.collectAsState()
    val tabs = if (manager) MANAGER_TABS else BOTTOM_TABS.filter { it.first != "schedule" || bootstrapNow?.scheduleVisible != false }

    // Menu lateral do gestor: todas as telas e as configurações do app.
    val drawerState = androidx.compose.material3.rememberDrawerState(androidx.compose.material3.DrawerValue.Closed)
    val drawerScope = androidx.compose.runtime.rememberCoroutineScope()
    fun goTo(target: String) {
        drawerScope.launch { drawerState.close() }
        if (target == route) return
        nav.navigate(target) {
            popUpTo(root) { saveState = true }
            launchSingleTop = true
            restoreState = true
        }
    }
    androidx.compose.material3.ModalNavigationDrawer(
        drawerState = drawerState,
        gesturesEnabled = manager && (drawerState.isOpen || route == root),
        drawerContent = {
            if (manager) ManagerDrawer(vm, route, onNavigate = ::goTo, onPassword = { goTo("gestao/senha") })
        },
    ) {
    Scaffold(
        topBar = {
            CenterAlignedTopAppBar(
                title = { Text(TITLES[route] ?: "CHECK-ON", fontWeight = FontWeight.Bold) },
                actions = {
                    if (route == root) ThemeButton(vm.themeSettings)
                },
                navigationIcon = {
                    if (canGoBack) {
                        // Passa pelo mesmo caminho do "voltar" do celular, para a tela poder interceptar (ex.: inspeção).
                        IconButton(onClick = { backDispatcher?.onBackPressed() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Voltar") }
                    } else if (manager) {
                        IconButton(onClick = { drawerScope.launch { drawerState.open() } }) { Icon(Icons.Filled.Menu, contentDescription = "Menu") }
                    }
                },
                colors = TopAppBarDefaults.centerAlignedTopAppBarColors(containerColor = Palette.Surface),
            )
        },
        // Barra de baixo nas telas principais (opção B): Início, Rota, Escala e Histórico.
        bottomBar = {
            if (tabs.any { it.first == route }) {
                BottomTabs(route, tabs) { target ->
                    nav.navigate(target) {
                        popUpTo(root) { saveState = true }
                        launchSingleTop = true
                        restoreState = true
                    }
                }
            }
        },
        containerColor = Palette.Background,
    ) { padding ->
        // consumeWindowInsets: o imePadding das telas não soma de novo a barra de navegação.
        Box(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding)) {
            NavHost(nav, startDestination = root) {
                composable("home") {
                    HomeScreen(
                        vm,
                        onNewInspection = { nav.navigate("vehicles") },
                        onVehicle = { nav.navigate("vehicle/$it") },
                        onQueue = { nav.navigate("queue") },
                        onResumeDraft = { v, t -> nav.navigate("inspection/$v/$t") },
                        onRoute = { nav.navigate("route") },
                        onHistory = { nav.navigate("history") },
                        onDamage = { nav.navigate("damage") },
                        onFuel = { nav.navigate("fuel") },
                        onBreath = { nav.navigate("breath") },
                        onTeam = { nav.navigate("team") },
                    )
                }
                composable("team") { TeamScreen(vm, onDriver = { nav.navigate("team/$it") }) }
                composable("team/{id}") { back -> TeamDriverScreen(vm, back.arguments?.getString("id") ?: "", onInspection = { nav.navigate("gestao/inspecao/$it") }) }
                composable("gestao") {
                    ManagerScreen(vm, onTeam = { nav.navigate("team") }, onNcs = { nav.navigate("gestao/ncs") }, onExtras = { nav.navigate("gestao/extras") }, onSchedule = { nav.navigate("gestao/escala") }, onMyWork = { nav.navigate("home") }, onFleet = { nav.navigate("gestao/frota") }, onDay = { nav.navigate("gestao/dia") }, onFuel = { nav.navigate("gestao/abastecimentos") }, onExpirations = { nav.navigate("gestao/vencimentos") }, onPerformance = { nav.navigate("gestao/desempenho") }, onRatings = { nav.navigate("gestao/avaliacoes") }, onMaintenance = { nav.navigate("gestao/manutencao") }, onSuggestions = { nav.navigate("gestao/sugestoes") }, onPeople = { nav.navigate("gestao/colaboradores") }, onVehicleKm = { nav.navigate("gestao/km-veiculos") }, onInspections = { nav.navigate("gestao/inspecoes") }, onRoutes = { nav.navigate("gestao/rotas") })
                }
                composable("gestao/ncs") { ManagerNcListScreen(vm, onOpen = { nav.navigate("gestao/nc/$it") }) }
                composable("gestao/nc/{id}") { back -> ManagerNcScreen(vm, back.arguments?.getString("id") ?: "") }
                composable("gestao/extras") { ManagerExtraShiftsScreen(vm) }
                composable("gestao/escala") { ManagerScheduleScreen(vm, onTools = { nav.navigate("gestao/escala/ferramentas") }) }
                composable("gestao/escala/ferramentas") { ScheduleToolsScreen(vm, onGenerate = { nav.navigate("gestao/escala/gerar/$it") }) }
                composable("gestao/escala/gerar/{month}") { back -> SchedulePlanScreen(vm, back.arguments?.getString("month") ?: "", onDone = { nav.popBackStack() }) }
                composable("gestao/manutencao/planos") { MaintenancePlansScreen(vm) }
                composable("gestao/veiculos") { VehicleAdminScreen(vm, onEdit = { nav.navigate("gestao/veiculo-cadastro/${it ?: "novo"}") }) }
                composable("gestao/veiculo-cadastro/{id}") { back -> VehicleFormScreen(vm, back.arguments?.getString("id")?.takeIf { it != "novo" }, onDone = { nav.popBackStack() }) }
                composable("gestao/colaborador/{id}") { back -> EmployeeFormScreen(vm, back.arguments?.getString("id")?.takeIf { it != "novo" }, onDone = { nav.popBackStack() }) }
                composable("gestao/senha") { ChangePasswordScreen(vm, voluntary = true, onDone = { nav.popBackStack() }) }
                composable("gestao/frota") { ManagerFleetScreen(vm, onVehicle = { nav.navigate("gestao/veiculo/$it") }) }
                composable("gestao/veiculo/{id}") { back ->
                    ManagerVehicleScreen(vm, back.arguments?.getString("id") ?: "", onNc = { nav.navigate("gestao/nc/$it") }, onInspection = { nav.navigate("gestao/inspecao/$it") })
                }
                composable("gestao/desempenho") { ManagerPerformanceScreen(vm, onDriver = { nav.navigate("team/$it") }) }
                composable("gestao/avaliacoes") { ManagerRatingsScreen(vm) }
                composable("gestao/manutencao") { ManagerMaintenanceScreen(vm, onVehicle = { nav.navigate("gestao/veiculo/$it") }, onPlans = { nav.navigate("gestao/manutencao/planos") }) }
                composable("gestao/sugestoes") { ManagerSuggestionsScreen(vm) }
                composable("gestao/colaboradores") { ManagerPeopleScreen(vm, onPerson = { nav.navigate("team/$it") }, onNew = { nav.navigate("gestao/colaborador/novo") }, onEdit = { nav.navigate("gestao/colaborador/$it") }) }
                composable("gestao/km-veiculos") { ManagerVehicleKmScreen(vm, onVehicle = { nav.navigate("gestao/veiculo/$it") }) }
                composable("gestao/dia") { ManagerDayScreen(vm, onDriver = { nav.navigate("team/$it") }, onInspection = { nav.navigate("gestao/inspecao/$it") }) }
                composable("gestao/inspecao/{id}") { back -> ManagerInspectionScreen(vm, back.arguments?.getString("id") ?: "", onDeleted = { nav.popBackStack() }) }
                composable("gestao/abastecimentos") { ManagerFuelScreen(vm) }
                composable("gestao/rotas") { ManagerRoutesScreen(vm) }
                composable("gestao/inspecoes") { ManagerInspectionsScreen(vm, onInspection = { nav.navigate("gestao/inspecao/$it") }) }
                composable("gestao/vencimentos") { ManagerExpirationsScreen(vm) }
                composable("schedule") { ScheduleScreen(vm) }
                composable("damage") {
                    val context = androidx.compose.ui.platform.LocalContext.current
                    DamageScreen(vm, onDone = {
                        android.widget.Toast.makeText(context, "Relato guardado. O gestor recebe assim que houver internet.", android.widget.Toast.LENGTH_LONG).show()
                        nav.popBackStack()
                    })
                }
                composable("fuel") {
                    val context = androidx.compose.ui.platform.LocalContext.current
                    FuelScreen(vm, onDone = {
                        android.widget.Toast.makeText(context, "Abastecimento registrado.", android.widget.Toast.LENGTH_LONG).show()
                        nav.popBackStack()
                    })
                }
                composable("breath") {
                    val context = androidx.compose.ui.platform.LocalContext.current
                    BreathScreen(vm, onApproved = {
                        android.widget.Toast.makeText(context, "Teste aprovado e guardado.", android.widget.Toast.LENGTH_LONG).show()
                        nav.popBackStack()
                    })
                }
                composable("history") { HistoryScreen(vm, onOpen = { nav.navigate("history/$it") }) }
                composable("history/{id}") { back -> HistoryDetailScreen(vm, back.arguments?.getString("id") ?: "") }
                composable("vehicles") { BreathLock(vm, onBreath = { nav.navigate("breath") }) { VehiclesScreen(vm, onVehicle = { nav.navigate("vehicle/$it") }) } }
                composable("vehicle/{id}") { back ->
                    BreathLock(vm, onBreath = { nav.navigate("breath") }) {
                        VehicleScreen(vm, back.arguments?.getString("id") ?: "", onStart = { v, t -> nav.navigate("inspection/$v/$t") })
                    }
                }
                composable("inspection/{vehicleId}/{templateId}") { back ->
                    BreathLock(vm, onBreath = { nav.navigate("breath") }) { InspectionScreen(
                        vm,
                        vehicleId = back.arguments?.getString("vehicleId") ?: "",
                        templateId = back.arguments?.getString("templateId") ?: "",
                        onDone = { clientId -> nav.goHomeThen("done/$clientId") },
                        onDiscarded = { nav.popBackStack() },
                        onLeave = { nav.popBackStack() },
                        // Troca de veículo: a mesma inspeção reabre no veículo novo (sem voltar para a anterior).
                        onVehicleChanged = { v, t ->
                            nav.navigate("inspection/$v/$t") { popUpTo("inspection/{vehicleId}/{templateId}") { inclusive = true } }
                        },
                    ) }
                }
                composable("done/{clientId}") { back ->
                    DoneScreen(
                        vm,
                        clientId = back.arguments?.getString("clientId") ?: "",
                        onNew = { nav.goHomeThen("vehicles") },
                        onHome = { nav.popBackStack("home", inclusive = false) },
                        onOpenInspection = { v, t -> nav.goHomeThen("inspection/$v/$t") },
                    )
                }
                composable("route") {
                    RouteScreen(
                        vm,
                        onBreath = { nav.navigate("breath") },
                        onOpenVehicle = { nav.navigate("vehicle/$it") },
                        onOpenInspection = { v, t -> nav.navigate("inspection/$v/$t") },
                    )
                }
                composable("queue") { QueueScreen(vm, onOpenInspection = { v, t -> nav.goHomeThen("inspection/$v/$t") }) }
            }
        }
    }
    }
}

/**
 * Barra de status e de navegação com as cores do tema escolhido no app
 * (o tema do sistema em values-night só acompanha o modo do celular).
 */
@Suppress("DEPRECATION")
@Composable
private fun ComponentActivity.SystemBars(dark: Boolean) {
    val statusBar = Palette.Surface.toArgb()
    val navigationBar = Palette.Background.toArgb()
    SideEffect {
        window.statusBarColor = statusBar
        window.navigationBarColor = navigationBar
        window.setBackgroundDrawable(ColorDrawable(navigationBar))
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }
}

/** Volta para o início e abre a tela pedida (o "voltar" do celular leva ao início). */
private fun NavHostController.goHomeThen(route: String) {
    navigate(route) { popUpTo("home") { inclusive = false } }
}
