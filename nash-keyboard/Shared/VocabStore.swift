import Foundation

/// Palavra salva pelo toque no teclado, com a frase de onde veio.
public struct VocabEntry: Codable, Identifiable, Equatable {
    public var id: UUID
    public var wordPT: String
    public var wordEN: String
    public var sentencePT: String
    public var sentenceEN: String
    public var savedAt: Date
    // SRS simples (SM-2 leve)
    public var ease: Double
    public var intervalDays: Int
    public var repetitions: Int
    public var dueAt: Date

    public init(wordPT: String, wordEN: String, sentencePT: String, sentenceEN: String) {
        self.id = UUID()
        self.wordPT = wordPT
        self.wordEN = wordEN
        self.sentencePT = sentencePT
        self.sentenceEN = sentenceEN
        self.savedAt = Date()
        self.ease = 2.5
        self.intervalDays = 0
        self.repetitions = 0
        self.dueAt = Date()
    }
}

/// Persistência compartilhada app ↔ extensão via App Group.
/// Honesto: suiteName quase nunca devolve nil, então o fallback
/// .standard abaixo raramente acontece; sem Full Access o grupo
/// pode simplesmente não persistir/compartilhar na extensão.
public enum VocabStore {
    public static let appGroup = "group.com.lordcrono.nashkeyboard"
    private static let key = "nash.vocab.v1"

    /// Cacheado: recriar UserDefaults a cada load/save/aprendizado
    /// era alocação repetida no caminho da tecla.
    private static let defaults: UserDefaults =
        UserDefaults(suiteName: appGroup) ?? .standard

    public static func load() -> [VocabEntry] {
        guard let data = defaults.data(forKey: key),
              let list = try? JSONDecoder().decode([VocabEntry].self, from: data)
        else { return [] }
        return list.sorted { $0.savedAt > $1.savedAt }
    }

    public static func save(_ list: [VocabEntry]) {
        if let data = try? JSONEncoder().encode(list) {
            defaults.set(data, forKey: key)
        }
    }

    @discardableResult
    public static func add(wordPT: String, wordEN: String,
                           sentencePT: String, sentenceEN: String) -> VocabEntry {
        var list = load()
        if let i = list.firstIndex(where: {
            $0.wordPT.lowercased() == wordPT.lowercased()
        }) {
            return list[i]
        }
        let entry = VocabEntry(wordPT: wordPT, wordEN: wordEN,
                               sentencePT: sentencePT, sentenceEN: sentenceEN)
        list.append(entry)
        // Teto: vocabulário sem limite inchava o App Group e
        // a carga da extensão. Mantém os 1000 mais recentes.
        if list.count > 1000 {
            list = Array(list.sorted { $0.savedAt > $1.savedAt }.prefix(1000))
        }
        save(list)
        return entry
    }

    public static func update(_ entry: VocabEntry) {
        var list = load()
        if let i = list.firstIndex(where: { $0.id == entry.id }) {
            list[i] = entry
            save(list)
        }
    }

    public static func remove(id: UUID) {
        save(load().filter { $0.id != id })
    }

    // MARK: Aprendizado da correção (persistente)
    private static let correctionsKey = "nash.learnedCorrections.v1"
    private static let keptKey = "nash.keptWords.v1"

    /// Correções que o dono aceitou: erro -> forma certa.
    public static func loadCorrections() -> [String: String] {
        defaults.dictionary(forKey: correctionsKey) as? [String: String] ?? [:]
    }
    public static func learnCorrection(from wrong: String, to right: String) {
        var map = loadCorrections()
        // Teto do aprendizado: além de 1000, não cresce mais
        // (atualizar chave existente continua permitido).
        if map.count >= 1000, map[wrong.lowercased()] == nil { return }
        map[wrong.lowercased()] = right.lowercased()
        defaults.set(map, forKey: correctionsKey)
    }
    public static func forgetCorrection(for wrong: String) {
        var map = loadCorrections()
        map.removeValue(forKey: wrong.lowercased())
        defaults.set(map, forKey: correctionsKey)
    }
    /// Palavras que o dono manteve: nunca corrigir.
    public static func loadKeptWords() -> Set<String> {
        Set(defaults.stringArray(forKey: keptKey) ?? [])
    }
    public static func keepWord(_ word: String) {
        var kept = loadKeptWords()
        if kept.count >= 1000, !kept.contains(word.lowercased()) { return }
        kept.insert(word.lowercased())
        defaults.set(Array(kept), forKey: keptKey)
    }

    // MARK: Som e vibração (toggles independentes, padrão ligado)
    private static let soundKey = "nash.keySound.v1"
    private static let hapticKey = "nash.keyHaptic.v1"
    public static var keySoundEnabled: Bool {
        get { defaults.object(forKey: soundKey) as? Bool ?? true }
        set { defaults.set(newValue, forKey: soundKey) }
    }
    public static var keyHapticEnabled: Bool {
        get { defaults.object(forKey: hapticKey) as? Bool ?? true }
        set { defaults.set(newValue, forKey: hapticKey) }
    }

    // MARK: Modo música/gíria (persistente; padrão ligado)
    private static let slangKey = "nash.slangMode.v1"
    public static var slangModeEnabled: Bool {
        get { defaults.object(forKey: slangKey) as? Bool ?? true }
        set { defaults.set(newValue, forKey: slangKey) }
    }

    public static func due(now: Date = Date()) -> [VocabEntry] {
        load().filter { $0.dueAt <= now }
            .sorted { $0.dueAt < $1.dueAt }
    }

    /// SM-2 leve: quality 0 (errou) … 5 (fácil).
    public static func review(_ entry: VocabEntry, quality: Int) -> VocabEntry {
        var e = entry
        if quality < 3 {
            e.repetitions = 0
            e.intervalDays = 1
        } else {
            switch e.repetitions {
            case 0: e.intervalDays = 1
            case 1: e.intervalDays = 6
            default: e.intervalDays = max(1, Int(Double(e.intervalDays) * e.ease))
            }
            e.repetitions += 1
        }
        let q = Double(quality)
        e.ease = max(1.3, e.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
        e.dueAt = Calendar.current.date(byAdding: .day, value: e.intervalDays, to: Date()) ?? Date()
        update(e)
        return e
    }
}
