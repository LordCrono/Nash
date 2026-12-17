import SwiftUI
import UserNotifications

/// Quiz por notificação (gap Keyla): um lembrete diário local,
/// sem servidor e sem custo. O conteúdo é montado ao abrir o app
/// (iOS não deixa a extensão agendar nem atualizar em segundo
/// plano), então a palavra do aviso é a do último cartão da noite
/// conhecido. Só agenda se o dono ligar o toggle e der permissão.
enum QuizNotifier {
    private static let identifier = "nash.quiz.daily"

    static func reschedule() {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [identifier])
        guard VocabStore.quizNotificationEnabled else { return }
        let cards = VocabStore.nightlyCards()
        guard let first = cards.first else { return }
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            guard granted else { return }
            let content = UNMutableNotificationContent()
            content.title = "Quiz Nash Ω"
            content.body = "Como se diz “\(first.wordPT)” em inglês? "
                + "\(cards.count) cartão(ões) da noite te esperando."
            content.sound = .default
            var comps = DateComponents()
            comps.hour = VocabStore.quizNotificationHour
            comps.minute = 0
            let trigger = UNCalendarNotificationTrigger(
                dateMatching: comps, repeats: true)
            let request = UNNotificationRequest(
                identifier: identifier, content: content, trigger: trigger)
            center.add(request)
        }
    }
}

@main
struct NashKeyboardApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
    }
}

struct ContentView: View {
    var body: some View {
        TabView {
            SetupView()
                .tabItem { Label("Ativar", systemImage: "keyboard") }
            VocabView()
                .tabItem { Label("Vocabulário", systemImage: "book") }
            QuizView()
                .tabItem { Label("Quiz", systemImage: "brain.head.profile") }
            NightlyView()
                .tabItem { Label("Noite", systemImage: "moon.stars") }
        }
        .onAppear { QuizNotifier.reschedule() }
        .preferredColorScheme(.dark)
        .tint(Color(red: 0.85, green: 0.30, blue: 0.75))
    }
}

struct SetupView: View {
    @State private var keySound = VocabStore.keySoundEnabled
    @State private var keyHaptic = VocabStore.keyHapticEnabled
    @State private var quizNotify = VocabStore.quizNotificationEnabled
    @State private var quizHour = VocabStore.quizNotificationHour

    var body: some View {
        NavigationStack {
            List {
                Section("1 · Ativar o teclado") {
                    Text("Ajustes → Geral → Teclado → Teclados → Adicionar Novo Teclado → Nash Keyboard Ω")
                    Text("Depois toque em Nash Keyboard Ω e ligue “Permitir Acesso Total” para o vocabulário salvo chegar neste app e a tradução do sistema funcionar.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("2 · Baixar o idioma (uma vez)") {
                    Text("Ajustes → Geral → Traduzir → Idiomas Baixados → Português e Inglês (tradução do sistema no iOS 18+). Sem isso, o teclado usa o dicionário local embutido (marcado “local” na barra).")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("Teclas") {
                    Toggle("Som do teclado", isOn: $keySound)
                        .onChange(of: keySound) { _, v in
                            VocabStore.keySoundEnabled = v
                        }
                    Toggle("Vibração das teclas", isOn: $keyHaptic)
                        .onChange(of: keyHaptic) { _, v in
                            VocabStore.keyHapticEnabled = v
                        }
                }
                Section("Quiz da noite") {
                    Toggle("Notificação diária do quiz", isOn: $quizNotify)
                        .onChange(of: quizNotify) { _, v in
                            VocabStore.quizNotificationEnabled = v
                            QuizNotifier.reschedule()
                        }
                    Stepper("Horário: \(quizHour)h", value: $quizHour, in: 0...23)
                        .onChange(of: quizHour) { _, v in
                            VocabStore.quizNotificationHour = v
                            QuizNotifier.reschedule()
                        }
                    Text("Um aviso por dia com a palavra do primeiro cartão da noite. Sem servidor: o aviso é montado neste aparelho ao abrir o app.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("Como usar") {
                    Label("Digite em português: a barra mostra o inglês ao vivo", systemImage: "text.bubble")
                    Label("Toque na tradução para substituir o texto", systemImage: "arrow.left.arrow.right")
                    Label("Toque numa palavra para salvar no vocabulário", systemImage: "bookmark")
                    Label("♪ = modo música/gíria (trap, rua, estúdio)", systemImage: "music.note")
                    Label("Alto-falante ouve a pronúncia em inglês", systemImage: "speaker.wave.2")
                }
                Section("Honesto") {
                    Text("Instalado via SideStore com Apple ID gratuito: renova a cada 7 dias pelo próprio iPhone. Sem conta paga, sem servidor, tradução no aparelho.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Nash Keyboard Ω")
        }
    }
}

struct VocabView: View {
    @State private var entries: [VocabEntry] = []

    var body: some View {
        NavigationStack {
            List {
                if entries.isEmpty {
                    Text("Nenhuma palavra salva ainda. No teclado, toque numa palavra da frase para salvar com o contexto.")
                        .foregroundStyle(.secondary)
                }
                ForEach(entries) { entry in
                    VStack(alignment: .leading, spacing: 3) {
                        HStack {
                            Text(entry.wordPT).bold()
                            Image(systemName: "arrow.right")
                                .foregroundStyle(.pink)
                            Text(entry.wordEN)
                                .foregroundStyle(.blue)
                        }
                        if !entry.sentencePT.isEmpty {
                            Text(entry.sentencePT)
                                .font(.footnote).foregroundStyle(.secondary)
                            Text(entry.sentenceEN)
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
                .onDelete { offsets in
                    offsets.forEach { VocabStore.remove(id: entries[$0].id) }
                    entries = VocabStore.load()
                }
            }
            .navigationTitle("Vocabulário (\(entries.count))")
            .onAppear { entries = VocabStore.load() }
            .refreshable { entries = VocabStore.load() }
        }
    }
}

struct QuizView: View {
    @State private var queue: [VocabEntry] = []
    @State private var index = 0
    @State private var revealed = false
    @State private var done = 0

    var body: some View {
        NavigationStack {
            VStack(spacing: 20) {
                if queue.isEmpty {
                    Image(systemName: "checkmark.circle")
                        .font(.largeTitle).foregroundStyle(.green)
                    Text(done > 0 ? "Revisão de hoje concluída (\(done))."
                                  : "Nada para revisar agora. Salve palavras no teclado.")
                        .multilineTextAlignment(.center)
                    Button("Recarregar") { reload() }
                } else if index < queue.count {
                    let entry = queue[index]
                    Text("\(index + 1) de \(queue.count)")
                        .font(.caption).foregroundStyle(.secondary)
                    Text(entry.wordPT)
                        .font(.largeTitle.bold())
                    if !entry.sentencePT.isEmpty {
                        Text(entry.sentencePT)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                    }
                    if revealed {
                        Text(entry.wordEN)
                            .font(.title2)
                            .foregroundStyle(.blue)
                        HStack(spacing: 12) {
                            gradeButton("Errei", quality: 1, color: .red)
                            gradeButton("Difícil", quality: 3, color: .orange)
                            gradeButton("Bom", quality: 4, color: .green)
                            gradeButton("Fácil", quality: 5, color: .blue)
                        }
                    } else {
                        Button("Mostrar resposta") { revealed = true }
                            .buttonStyle(.borderedProminent)
                    }
                }
            }
            .padding()
            .navigationTitle("Quiz SRS")
            .onAppear { reload() }
        }
    }

    private func gradeButton(_ label: String, quality: Int, color: Color) -> some View {
        Button(label) {
            _ = VocabStore.review(queue[index], quality: quality)
            done += 1
            index += 1
            revealed = false
            if index >= queue.count { queue = []; index = 0 }
        }
        .buttonStyle(.bordered)
        .tint(color)
    }

    private func reload() {
        queue = VocabStore.due()
        index = 0
        revealed = false
    }
}

/// Cartões da noite (gap Keyla: 5 nightly cards): os vencidos do
/// dia primeiro, completando com os salvos mais recentes. Tocar
/// revela a resposta; avaliar alimenta o mesmo SRS do Quiz.
struct NightlyView: View {
    @State private var cards: [VocabEntry] = []
    @State private var revealed: Set<UUID> = []
    @State private var graded: Set<UUID> = []

    var body: some View {
        NavigationStack {
            List {
                if cards.isEmpty {
                    Text("Nenhum cartão ainda. Salve palavras no teclado tocando nelas na frase.")
                        .foregroundStyle(.secondary)
                }
                ForEach(cards) { entry in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(entry.wordPT).font(.title3.bold())
                        if !entry.sentencePT.isEmpty {
                            Text(entry.sentencePT)
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                        if graded.contains(entry.id) {
                            Label("Revisado", systemImage: "checkmark.circle")
                                .font(.footnote).foregroundStyle(.green)
                        } else if revealed.contains(entry.id) {
                            Text(entry.wordEN)
                                .font(.title3).foregroundStyle(.blue)
                            HStack(spacing: 10) {
                                gradeButton(entry, "Errei", quality: 1, color: .red)
                                gradeButton(entry, "Bom", quality: 4, color: .green)
                                gradeButton(entry, "Fácil", quality: 5, color: .blue)
                            }
                        } else {
                            Button("Mostrar resposta") {
                                revealed.insert(entry.id)
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
            .navigationTitle("Cartões da noite (\(cards.count))")
            .onAppear { reload() }
            .refreshable { reload() }
        }
    }

    private func gradeButton(_ entry: VocabEntry, _ label: String,
                             quality: Int, color: Color) -> some View {
        Button(label) {
            _ = VocabStore.review(entry, quality: quality)
            graded.insert(entry.id)
            QuizNotifier.reschedule()
        }
        .buttonStyle(.bordered)
        .tint(color)
    }

    private func reload() {
        cards = VocabStore.nightlyCards()
        revealed = []
        graded = []
    }
}
