import UIKit
import SwiftUI
import AVFoundation
import AudioToolbox

/// Extensão de teclado Nash Ω — escrita do zero.
/// Fluxo: digita PT → barra ao vivo mostra EN → toque na barra
/// substitui o texto → toque numa palavra salva vocabulário+frase.
final class KeyboardViewController: UIInputViewController {
    private let model = KeyboardModel()
    private var hosting: UIHostingController<KeyboardView>?
    private var heightConstraint: NSLayoutConstraint?

    override func viewDidLoad() {
        super.viewDidLoad()
        model.proxy = { [weak self] in self?.textDocumentProxy }
        model.onNextKeyboard = { [weak self] in self?.advanceToNextInputMode() }

        let host = UIHostingController(rootView: KeyboardView(model: model))
        // Altura FIXA: teclas nunca se mexem ao digitar.
        let height = view.heightAnchor.constraint(
            equalToConstant: KeyboardView.totalHeight)
        height.priority = UILayoutPriority(999)
        height.isActive = true
        heightConstraint = height
        host.view.backgroundColor = .clear
        host.view.translatesAutoresizingMaskIntoConstraints = false
        addChild(host)
        view.addSubview(host.view)
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            host.view.topAnchor.constraint(equalTo: view.topAnchor),
            host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        host.didMove(toParent: self)
        hosting = host
        // Aquece os caches de correção fora da main: sem isso, a
        // 1ª letra digitada paga a construção dos Sets/folded de
        // milhares de palavras no caminho da tecla.
        DispatchQueue.global(qos: .userInitiated).async {
            _ = AutocorrectPT.foldedVocabulary.count
            _ = AutocorrectPT.foldedBase.count
        }
    }

    override func viewWillLayoutSubviews() {
        super.viewWillLayoutSubviews()
        // Paisagem (largura > 500): 370pt cobria quase a tela
        // do 13 Mini. Compacto = 300pt, teclas mais baixas.
        let compact = view.bounds.width > 500
        let target: CGFloat = compact ? 300 : KeyboardView.totalHeight
        if heightConstraint?.constant != target {
            heightConstraint?.constant = target
        }
        if model.compact != compact { model.compact = compact }
    }

    override func textDidChange(_ textInput: UITextInput?) {
        super.textDidChange(textInput)
        model.refreshFromProxy()
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        model.needsGlobe = needsInputModeSwitchKey
        model.hasFullAccess = hasFullAccess
        model.reloadSettings()
        // Campo novo = estado novo: sem reset, o teclado reabria
        // em 123/caps do campo anterior e com aprendizado velho.
        model.resetForAppearance()
        model.refreshFromProxy()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        // Segurar apagar e trocar de teclado/app não pode deixar
        // timer de repetição (nem pronúncia) rodando escondido.
        model.stopTransient()
    }
}

/// Estado do teclado. O texto "antes do cursor" é a fonte da verdade:
/// a barra traduz a última frase digitada.
final class KeyboardModel: ObservableObject {
    var proxy: () -> UITextDocumentProxy? = { nil }
    var onNextKeyboard: () -> Void = {}
    @Published var needsGlobe = false
    /// Paisagem: altura compacta (controller ajusta a constraint).
    @Published var compact = false
    /// Haptic/som em extensão exigem Acesso Total; sem ele,
    /// nem tentar (iOS ignora e é caminho suspeito de crash).
    var hasFullAccess = false
    var soundEnabled = true
    var hapticEnabled = true
    func reloadSettings() {
        soundEnabled = VocabStore.keySoundEnabled
        hapticEnabled = VocabStore.keyHapticEnabled
    }

    @Published var currentText = ""          // texto antes do cursor
    @Published var translation = ""          // EN ao vivo
    @Published var translationIsLocal = true // dicionário vs Apple Translation
    /// Apple Translation falhou (pacote PT↔EN não baixado é o
    /// caso comum): a barra avisa em vez de fingir que traduziu.
    @Published var systemTranslationUnavailable = false
    @Published var shifted = false
    @Published var capsLock = false
    @Published var numbersMode = false
    @Published var symbolsMode = false   // segunda página 123 (#+=)
    @Published var suggestions: [String] = []  // correção PT (barra)
    @Published var slangMode = VocabStore.slangModeEnabled
    @Published var savedFlash: String?       // feedback "salvo: palavra"
    @Published var selectedWord: (pt: String, en: String)?
    @Published var returnLabel = "retorno"   // segue o campo (buscar/enviar…)

    /// Traits do campo hospedeiro: campo que pede sem correção
    /// (e-mail, usuário, código) não pode ser "corrigido", e
    /// campo sem maiúscula automática não ganha shift sozinho.
    private var hostAutocorrect = true
    private var hostAutoCap: UITextAutocapitalizationType = .sentences
    private var lastRefreshedText: String?

    /// Sob demanda: extensão tem teto de memória apertado; não
    /// criar sintetizador/haptic se o dono nunca usar.
    private var speech: AVSpeechSynthesizer?
    private var keyHaptic: UIImpactFeedbackGenerator?
    private var clickPlayer: AVAudioPlayer?
    private func synthesizer() -> AVSpeechSynthesizer {
        if let speech { return speech }
        let s = AVSpeechSynthesizer()
        speech = s
        return s
    }

    /// Feedback de tecla: vibração leve + clique PRÓPRIO bem
    /// baixinho (volume 0.08). O clique do sistema (1104) não
    /// tem controle de volume e o dono achou alto demais.
    func keyFeedback() {
        guard hasFullAccess else { return }
        if hapticEnabled {
            if keyHaptic == nil {
                keyHaptic = UIImpactFeedbackGenerator(style: .light)
            }
            keyHaptic?.impactOccurred(intensity: 0.5)
            keyHaptic?.prepare()
        }
        if soundEnabled { playSoftClick() }
    }

    private func playSoftClick() {
        if clickPlayer == nil {
            // Clique curto sintetizado: seno 1800Hz, 25ms, decay.
            let rate = 44100.0, frames = 1102
            var data = Data()
            // Cabeçalho WAV PCM16 mono.
            func u32(_ v: UInt32) { var x = v.littleEndian; data.append(Data(bytes: &x, count: 4)) }
            func u16(_ v: UInt16) { var x = v.littleEndian; data.append(Data(bytes: &x, count: 2)) }
            data.append("RIFF".data(using: .ascii)!); u32(UInt32(36 + frames * 2))
            data.append("WAVEfmt ".data(using: .ascii)!); u32(16); u16(1); u16(1)
            u32(UInt32(rate)); u32(UInt32(rate) * 2); u16(2); u16(16)
            data.append("data".data(using: .ascii)!); u32(UInt32(frames * 2))
            for i in 0..<frames {
                let t = Double(i) / rate
                let env = exp(-t * 220)
                let v = Int16(sin(2 * Double.pi * 1800 * t) * env * 9000)
                var x = v.littleEndian; data.append(Data(bytes: &x, count: 2))
            }
            clickPlayer = try? AVAudioPlayer(data: data)
            clickPlayer?.volume = 0.08
            clickPlayer?.prepareToPlay()
        }
        clickPlayer?.currentTime = 0
        clickPlayer?.play()
    }

    func toggleSlang() {
        slangMode.toggle()
        VocabStore.slangModeEnabled = slangMode
        updateLocalTranslation()
    }

    /// Estado limpo a cada campo/aparição + aprendizado relido
    /// (vocabulário editado no app reflete sem matar a extensão).
    func resetForAppearance() {
        stopTransient()
        shifted = false
        capsLock = false
        numbersMode = false
        symbolsMode = false
        manualShiftOffContext = nil
        autoShifted = false
        dismissedWord = nil
        selectedWord = nil
        savedFlash = nil
        lastRefreshedText = nil
        slangMode = VocabStore.slangModeEnabled
        learnedWords = Set(VocabStore.load().map { $0.wordPT.lowercased() })
            .union(VocabStore.loadKeptWords())
        learnedCorrections = VocabStore.loadCorrections()
    }

    func stopTransient() {
        backspacePressEnded()
        speech?.stopSpeaking(at: .immediate)
    }
    private var lastShiftTap: Date?
    private var backspaceDelay: DispatchWorkItem?
    private var backspacePressing = false
    private var dismissedWord: String?
    /// Vocabulário salvo pelo dono: nunca corrigir essas palavras.
    private lazy var learnedWords: Set<String> =
        Set(VocabStore.load().map { $0.wordPT.lowercased() })
            .union(VocabStore.loadKeptWords())
    private var manualShiftOffContext: String?
    /// Shift ligado pelo automático (não pelo dono): se o
    /// contexto deixar de ser início (apagou o espaço após
    /// '.'), desliga — antes ficava preso e capitalizava
    /// o meio da frase.
    private var autoShifted = false
    private lazy var learnedCorrections: [String: String] =
        VocabStore.loadCorrections()


    /// Última frase COM pontuação final. Após "?" a frase NÃO some:
    /// continua sendo a frase recém-fechada (tradução e pronúncia
    /// seguem disponíveis) até começar a próxima.
    var currentSentence: String {
        let separators: Set<Character> = [".", "!", "?", "\n"]
        let trimmed = currentText.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return "" }
        var start = trimmed.startIndex
        var idx = trimmed.startIndex
        while idx < trimmed.endIndex {
            let next = trimmed.index(after: idx)
            // "3.5" e "sr. joão" não cortam a frase: separador
            // só fecha frase se vier espaço/quebra depois dele.
            if separators.contains(trimmed[idx]), next < trimmed.endIndex,
               trimmed[next] == " " || trimmed[next] == "\n" {
                // "sr. joão" / "etc. e tal" não cortam a frase.
                let before = trimmed[..<idx].split(separator: " ")
                    .last.map { $0.lowercased() } ?? ""
                let abbrev: Set<String> = ["sr", "sra", "dr", "dra",
                    "prof", "profa", "etc", "ex", "av", "pág"]
                if trimmed[idx] != "." || !abbrev.contains(before) {
                    start = next
                }
            }
            idx = next
        }
        let segment = String(trimmed[start...])
            .trimmingCharacters(in: .whitespaces)
        return segment.isEmpty ? trimmed : segment
    }

    func refreshFromProxy() {
        let p = proxy()
        let text = p?.documentContextBeforeInput ?? ""
        let newAutocorrect = p?.autocorrectionType != .no
        let newAutoCap = p?.autocapitalizationType ?? .sentences
        let newReturn = Self.label(for: p?.returnKeyType ?? .default)
        let traitsChanged = newAutocorrect != hostAutocorrect
            || newAutoCap != hostAutoCap || newReturn != returnLabel
        hostAutocorrect = newAutocorrect
        hostAutoCap = newAutoCap
        if returnLabel != newReturn { returnLabel = newReturn }
        // insertText/deleteBackward disparam textDidChange além do
        // refresh manual: sem dedupe, tradução+sugestões (varredura
        // do vocabulário) rodavam 2x por tecla.
        if text == lastRefreshedText, !traitsChanged { return }
        lastRefreshedText = text
        currentText = text
        if currentWord.isEmpty { dismissedWord = nil }
        // Desligar manual vale só naquele contexto exato; depois
        // que o texto muda, voltar ao mesmo ponto rearma o auto.
        if let manual = manualShiftOffContext, manual != currentText {
            manualShiftOffContext = nil
        }
        // Maiúscula automática conforme o campo (igual iOS),
        // respeitando desligar manual naquele contexto.
        if hostAutoCap == .allCharacters {
            capsLock = true
            shifted = true
        } else if !capsLock, manualShiftOffContext != currentText {
            let t = currentText
            let shouldShift: Bool
            switch hostAutoCap {
            case .none:
                shouldShift = false
            case .words:
                shouldShift = t.isEmpty || t.hasSuffix(" ")
                    || t.hasSuffix("\n")
            default: // .sentences
                shouldShift = t.isEmpty || t.hasSuffix(". ")
                    || t.hasSuffix("! ") || t.hasSuffix("? ")
                    || t.hasSuffix("\n")
            }
            if shouldShift {
                shifted = true
                autoShifted = true
            } else if autoShifted {
                shifted = false
                autoShifted = false
            }
        }
        updateLocalTranslation()
        updateSuggestions()
    }

    private static func label(for type: UIReturnKeyType) -> String {
        switch type {
        case .search: return "buscar"
        case .send: return "enviar"
        case .go: return "ir"
        case .done: return "ok"
        case .next: return "seguinte"
        case .join: return "entrar"
        case .route: return "rota"
        case .emergencyCall: return "ligar"
        case .continue: return "continuar"
        default: return "retorno"
        }
    }

    /// Palavra sendo digitada (letras no fim do texto antes do cursor).
    var currentWord: String {
        var word = ""
        for ch in currentText.reversed() {
            if ch.isLetter { word.insert(ch, at: word.startIndex) } else { break }
        }
        return word
    }

    /// Palavras anteriores à atual (contexto p/ bigramas/ranking).
    /// Varre só o fim do texto: lowercased()+split() do documento
    /// inteiro a cada tecla pesava em nota longa.
    var previousWords: [String] {
        var rest = currentWord.isEmpty
            ? Substring(currentText)
            : currentText.dropLast(currentWord.count)
        var words: [String] = []
        while words.count < 3, !rest.isEmpty {
            while let last = rest.last, !last.isLetter { rest.removeLast() }
            var word = ""
            while let last = rest.last, last.isLetter {
                word.insert(last, at: word.startIndex)
                rest.removeLast()
            }
            if word.isEmpty { break }
            words.insert(word.lowercased(), at: 0)
        }
        return words
    }

    func updateSuggestions() {
        let word = currentWord
        guard hostAutocorrect, !numbersMode, dismissedWord != word else {
            suggestions = []
            return
        }
        if word.isEmpty {
            // Após espaço/pontuação: previsão pelo contexto (bigramas).
            suggestions = currentText.hasSuffix("?")
                ? ["sim", "não", "obrigado"]
                : AutocorrectPT.nextWords(after: previousWords)
            return
        }
        // 1 letra também sugere de verdade (prefixo), não lista fixa.
        suggestions = AutocorrectPT.suggestions(
            for: word, learned: learnedWords,
            learnedCorrections: learnedCorrections,
            previous: previousWords)
            .map { cased($0, like: word) }
    }

    private func cased(_ s: String, like word: String) -> String {
        // Caps lock: "VOCE" corrige p/ "VOCÊ", não "Você".
        if word.count > 1, word.allSatisfy({ $0.isUppercase }) {
            return s.uppercased()
        }
        guard word.first?.isUppercase == true, let f = s.first else { return s }
        return f.uppercased() + s.dropFirst()
    }

    /// Toque numa sugestão: troca a palavra atual por ela + espaço.
    func applySuggestion(_ suggestion: String) {
        let word = currentWord
        // Aprende só erro de verdade: completar prefixo ("trab" ->
        // "trabalho") ou trocar palavra certa ("quer" -> "quero",
        // "pra" -> "para") não pode virar correção automática
        // permanente daquela forma.
        if !word.isEmpty, word.lowercased() != suggestion.lowercased(),
           !suggestion.lowercased().hasPrefix(word.lowercased()),
           !AutocorrectPT.isKnown(word, learned: learnedWords) {
            VocabStore.learnCorrection(from: word, to: suggestion)
            learnedCorrections[word.lowercased()] = suggestion.lowercased()
        }
        keyFeedback()
        for _ in word { proxy()?.deleteBackward() }
        // Previsão após "?" não cola na pontuação: "? sim ".
        let needsSpace = word.isEmpty && !currentText.isEmpty
            && !currentText.hasSuffix(" ") && !currentText.hasSuffix("\n")
            && (currentText.last.map { ",;:!?.)".contains($0) } ?? false)
        proxy()?.insertText((needsSpace ? " " : "") + suggestion + " ")
        // Sugestão consome o shift de 1 letra (senão a próxima
        // palavra nascia maiúscula no meio da frase).
        if shifted && !capsLock { shifted = false; autoShifted = false }
        dismissedWord = nil
        refreshFromProxy()
    }

    /// Toque na palavra original (aspas): mantém como está.
    func keepCurrentWord() {
        keyFeedback()
        // Aprende: palavra mantida nunca mais é corrigida.
        if !currentWord.isEmpty {
            VocabStore.keepWord(currentWord)
            learnedWords.insert(currentWord.lowercased())
            VocabStore.forgetCorrection(for: currentWord)
            learnedCorrections.removeValue(forKey: currentWord.lowercased())
        }
        dismissedWord = currentWord
        suggestions = []
    }

    /// Shift estilo iPhone: toque = maiúscula 1x, toque duplo = caps.
    func toggleShift() {
        autoShifted = false
        keyFeedback()
        let now = Date()
        if capsLock {
            capsLock = false; shifted = false
            manualShiftOffContext = currentText
            // Sem zerar, o toque seguinte rápido reentrava em caps
            // em vez de ligar shift de 1 letra.
            lastShiftTap = nil
            return
        } else if let last = lastShiftTap, now.timeIntervalSince(last) < 0.35 {
            capsLock = true; shifted = true
        } else {
            shifted.toggle()
            manualShiftOffContext = shifted ? nil : currentText
        }
        lastShiftTap = now
    }

    /// Toque: apaga exatamente 1. Segurar: repete só após 0,5s.
    func backspacePressBegan() {
        guard !backspacePressing else { return }
        backspacePressing = true
        keyFeedback()
        backspace()
        // Repete 1 por vez (decisão GPT), acelerando como o
        // nativo: 90ms -> 40ms. Fixo em 90ms parecia travado
        // apagando frase longa.
        func scheduleRepeat(_ count: Int) {
            let interval = max(0.04, 0.09 - Double(count) * 0.005)
            let item = DispatchWorkItem { [weak self] in
                guard let self, self.backspacePressing else { return }
                self.backspace(fromRepeat: true)
                scheduleRepeat(count + 1)
            }
            backspaceDelay = item
            DispatchQueue.main.asyncAfter(
                deadline: .now() + interval, execute: item)
        }
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.backspacePressing else { return }
            scheduleRepeat(0)
        }
        backspaceDelay = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5, execute: work)
    }

    func backspacePressEnded() {
        backspacePressing = false
        backspaceDelay?.cancel(); backspaceDelay = nil
    }

    func updateLocalTranslation() {
        let sentence = currentSentence
        var out = LocalDictionary.translate(sentence, slangMode: slangMode)
        // Preserva ? ! . final na tradução (frase não some no "?").
        if let last = sentence.last, ".!?".contains(last),
           !out.isEmpty, out.last != last { out += String(last) }
        translation = out
        translationIsLocal = true
    }

    /// Apple Translation (quando disponível) sobrescreve a local.
    func applySystemTranslation(_ text: String) {
        guard !text.isEmpty else { return }
        translation = text
        translationIsLocal = false
        systemTranslationUnavailable = false
    }

    func markSystemTranslationUnavailable() {
        if !systemTranslationUnavailable {
            systemTranslationUnavailable = true
        }
    }

    /// Acento do toque longo: troca a letra já inserida,
    /// nunca soma ("a" + "á" virava "aá").
    func replaceLastInserted(with s: String) {
        proxy()?.deleteBackward()
        proxy()?.insertText(s)
        keyFeedback()
        if shifted && !capsLock { shifted = false; autoShifted = false }
        refreshFromProxy()
    }

    func insert(_ s: String) {
        // Qualquer inserção nova encerra a janela de desfazer a
        // correção anterior com apagar (antes só letra limpava e
        // um apagar tardio podia restaurar palavra velha).
        // Correção ao fechar a palavra com pontuação. Pontuação
        // mora na página 123: sem force, o guard de numbersMode
        // tornava esta correção código morto ("voce?" não
        // corrigia). "." fica de fora p/ não quebrar URL/e-mail
        // ("correcao.com" não pode virar "correção.com").
        if [",", "?", "!", ";", ":"].contains(s) {
            applyConfidentCorrection(force: true)
        }
        proxy()?.insertText(s)
        keyFeedback()
        // Espaço/quebra não consomem o shift de 1 letra.
        if shifted && !capsLock, s.first?.isWhitespace != true {
            shifted = false
            autoShifted = false
        }
        refreshFromProxy()
    }

    /// Apagar apaga SEMPRE exatamente 1 caractere por toque
    /// (e 1 por repetição ao segurar) — decisão GPT,
    /// 2026-12-16. Sem recuperação pós-correção no backspace:
    /// desfazer correção é tocar na palavra original na barra
    /// de sugestões antes de fechar a palavra, ou apagar e
    /// redigitar. `fromRepeat` mantido só p/ a chamada do
    /// timer; o comportamento é idêntico.
    func backspace(fromRepeat: Bool = false) {
        _ = fromRepeat
        proxy()?.deleteBackward()
        refreshFromProxy()
    }

    /// Espaço: aplica correção PT confiante; espaço duplo vira ". "
    /// (igual ao teclado do iPhone).
    func space() {
        if currentText.hasSuffix(" "),
           !currentText.hasSuffix(". "),
           let before = currentText.dropLast().last, before.isLetter {
            keyFeedback()
            proxy()?.deleteBackward()
            proxy()?.insertText(". ")
            shifted = !capsLock
            autoShifted = !capsLock
            numbersMode = false
            symbolsMode = false
            refreshFromProxy()
            return
        }
        // Pontuação de fim de frase + espaço volta p/ letras,
        // igual ao nativo (antes ficava preso no 123 p/ a
        // próxima palavra). Vírgula não volta: lista "1, 2, 3".
        let returnToLetters = numbersMode
            && (currentText.last.map { ".?!".contains($0) } ?? false)
        // Espaço fecha palavra também vindo da página 123.
        if applyConfidentCorrection(force: true) {
            keyFeedback()
            proxy()?.insertText(" ")
            if returnToLetters {
                numbersMode = false
                symbolsMode = false
            }
            refreshFromProxy()
            return
        }
        insert(" ")
        if returnToLetters {
            numbersMode = false
            symbolsMode = false
            updateSuggestions()
        }
    }
    /// Token atual com hífen/apóstrofo interno (ex.: correcao-automatica,
    /// d'água). Sem separador interno, é a palavra atual.
    var currentToken: String {
        var token = ""
        for ch in currentText.reversed() {
            if ch.isLetter || ch == "-" || ch == "'" {
                token.insert(ch, at: token.startIndex)
            } else { break }
        }
        // Separador nas pontas não faz parte do token.
        while let f = token.first, !f.isLetter { token.removeFirst() }
        while let l = token.last, !l.isLetter { token.removeLast() }
        return token
    }

    /// Aplica correção confiante na palavra atual. True se trocou.
    /// Com hífen/apóstrofo, corrige cada parte (correcao-automatica →
    /// correção-automática); parte correta/curta fica intacta.
    @discardableResult
    private func applyConfidentCorrection(force: Bool = false) -> Bool {
        let word = currentWord
        guard hostAutocorrect, !numbersMode || force,
              !word.isEmpty, dismissedWord != word
        else { return false }
        let token = currentToken
        // 1ª palavra da frase vem maiúscula do auto-shift, não é
        // nome próprio: correção vale igual ao meio da frase.
        let beforeToken = currentText.dropLast(token.count)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let sentenceStart = beforeToken.isEmpty
            || (beforeToken.last.map { ".!?".contains($0) } ?? false)
        // Partes e separadores: última parte usa correção confiante;
        // partes antes de hífen/apóstrofo só correção óbvia, pra não
        // quebrar composto válido fora do vocabulário (guarda-chuva).
        var parts: [String] = [""]
        var separators: [Character] = []
        for ch in token {
            if ch.isLetter { parts[parts.count - 1].append(ch) }
            else { separators.append(ch); parts.append("") }
        }
        var applied = ""
        for (i, part) in parts.enumerated() {
            let fix = i == parts.count - 1
                ? AutocorrectPT.confidentCorrection(
                    for: part, learned: learnedWords,
                    learnedCorrections: learnedCorrections,
                    sentenceStart: sentenceStart && i == 0,
                    previous: previousWords)
                : AutocorrectPT.obviousCorrection(for: part)
            applied += fix.map { cased($0, like: part) } ?? part
            if i < separators.count { applied.append(separators[i]) }
        }
        guard applied != token else { return false }
        for _ in token { proxy()?.deleteBackward() }
        proxy()?.insertText(applied)
        return true
    }

    func newline() {
        applyConfidentCorrection(force: true)
        numbersMode = false
        symbolsMode = false
        insert("\n")
    }

    /// Toque na barra: apaga a frase PT e escreve a tradução EN.
    func replaceWithTranslation() {
        let sentence = currentSentence
        guard !sentence.isEmpty, !translation.isEmpty,
              sentence.lowercased() != translation.lowercased() else { return }
        // Apaga exatamente a frase exibida + espaços finais,
        // nada além (sem comer o "." da frase anterior).
        var deleteCount = sentence.count
        var trailingSpaces = 0
        var rest = currentText
        while rest.hasSuffix(" ") {
            deleteCount += 1
            trailingSpaces += 1
            rest.removeLast()
        }
        guard rest.hasSuffix(sentence) else { return }
        for _ in 0..<deleteCount { proxy()?.deleteBackward() }
        // Preserva o espaço que já separava a próxima palavra:
        // sem ele, digitar em seguida colava na tradução.
        proxy()?.insertText(translation + (trailingSpaces > 0 ? " " : ""))
        selectedWord = nil
        savedFlash = nil
        refreshFromProxy()
    }

    /// Toque numa palavra da frase: mostra significado e salva.
    func tapWord(_ pt: String) {
        // Normaliza 1x: salvar "casa," e "casa" como entradas
        // diferentes poluía o vocabulário e o aprendizado.
        let clean = pt.lowercased()
            .trimmingCharacters(in: .punctuationCharacters)
        guard !clean.isEmpty else { return }
        let en = LocalDictionary.translateWord(clean, slangMode: slangMode)
            ?? LocalDictionary.translate(clean, slangMode: slangMode)
        selectedWord = (clean, en)
        learnedWords.insert(clean)
        VocabStore.add(wordPT: clean, wordEN: en,
                       sentencePT: currentSentence,
                       sentenceEN: translation)
        savedFlash = clean
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
            if self?.savedFlash == clean { self?.savedFlash = nil }
        }
    }

    func speakTranslation() {
        // Com "?" a tradução continua; se estiver vazia, recalcula.
        if translation.isEmpty { updateLocalTranslation() }
        guard !translation.isEmpty else { return }
        let utterance = AVSpeechUtterance(string: translation)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.92
        synthesizer().stopSpeaking(at: .immediate)
        synthesizer().speak(utterance)
    }

    func speakWord(_ en: String) {
        let utterance = AVSpeechUtterance(string: en)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        // Sem parar antes, toques repetidos enfileiravam vozes.
        synthesizer().stopSpeaking(at: .immediate)
        synthesizer().speak(utterance)
    }
}
