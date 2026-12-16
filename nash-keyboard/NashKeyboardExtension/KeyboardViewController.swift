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
    }

    override func textDidChange(_ textInput: UITextInput?) {
        super.textDidChange(textInput)
        model.refreshFromProxy()
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        model.needsGlobe = needsInputModeSwitchKey
        model.hasFullAccess = hasFullAccess
        model.refreshFromProxy()
    }
}

/// Estado do teclado. O texto "antes do cursor" é a fonte da verdade:
/// a barra traduz a última frase digitada.
final class KeyboardModel: ObservableObject {
    var proxy: () -> UITextDocumentProxy? = { nil }
    var onNextKeyboard: () -> Void = {}
    @Published var needsGlobe = false
    /// Haptic/som em extensão exigem Acesso Total; sem ele,
    /// nem tentar (iOS ignora e é caminho suspeito de crash).
    var hasFullAccess = false

    @Published var currentText = ""          // texto antes do cursor
    @Published var translation = ""          // EN ao vivo
    @Published var translationIsLocal = true // dicionário vs Apple Translation
    @Published var shifted = false
    @Published var capsLock = false
    @Published var numbersMode = false
    @Published var symbolsMode = false   // segunda página 123 (#+=)
    @Published var suggestions: [String] = []  // correção PT (barra)
    @Published var slangMode = true          // modo música/gíria ligado
    @Published var savedFlash: String?       // feedback "salvo: palavra"
    @Published var selectedWord: (pt: String, en: String)?

    private let speech = AVSpeechSynthesizer()
    /// Haptic leve de tecla (reutilizado: criar por toque atrasa).
    /// Em extensão de teclado, vibração exige Acesso Total ligado
    /// (já pedido pelo Nash); sem ele, o iOS ignora em silêncio.
    private let keyHaptic = UIImpactFeedbackGenerator(style: .light)

    /// Feedback de tecla igual ao nativo: vibração leve + clique
    /// iOS (1104). O som do sistema respeita o modo silencioso e
    /// o ajuste "Som do teclado" do iPhone.
    func keyFeedback() {
        guard hasFullAccess else { return }
        keyHaptic.impactOccurred(intensity: 0.6)
        keyHaptic.prepare()
        AudioServicesPlaySystemSound(1104)
    }

    init() { keyHaptic.prepare() }
    private var lastShiftTap: Date?
    private var backspaceTimer: Timer?
    private var backspaceDelay: DispatchWorkItem?
    private var backspacePressing = false
    private var dismissedWord: String?
    /// Vocabulário salvo pelo dono: nunca corrigir essas palavras.
    private lazy var learnedWords: Set<String> =
        Set(VocabStore.load().map { $0.wordPT.lowercased() })

    /// Última frase COM pontuação final. Após "?" a frase NÃO some:
    /// continua sendo a frase recém-fechada (tradução e pronúncia
    /// seguem disponíveis) até começar a próxima.
    var currentSentence: String {
        let separators: Set<Character> = [".", "!", "?", "\n"]
        let trimmed = currentText.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return "" }
        // Segmento após o último separador interno.
        var start = trimmed.startIndex
        var idx = trimmed.startIndex
        while idx < trimmed.endIndex {
            if separators.contains(trimmed[idx]),
               trimmed.index(after: idx) < trimmed.endIndex {
                start = trimmed.index(after: idx)
            }
            idx = trimmed.index(after: idx)
        }
        let segment = String(trimmed[start...])
            .trimmingCharacters(in: .whitespaces)
        return segment.isEmpty ? trimmed : segment
    }

    func refreshFromProxy() {
        currentText = proxy()?.documentContextBeforeInput ?? ""
        // Janela de recuperação (E11-09/E12-11): válida só enquanto
        // o texto termina na palavra trocada (+ delimitador). Digitar
        // a próxima palavra ou mover o cursor encerra a janela.
        if let lc = lastCorrection,
           !currentText.hasSuffix(lc.applied + lc.delimiter),
           !currentText.hasSuffix(lc.applied) {
            lastCorrection = nil
        }
        updateLocalTranslation()
        updateSuggestions()
    }

    /// Palavra sendo digitada (letras no fim do texto antes do cursor).
    var currentWord: String {
        var word = ""
        for ch in currentText.reversed() {
            if ch.isLetter { word.insert(ch, at: word.startIndex) } else { break }
        }
        return word
    }

    func updateSuggestions() {
        let word = currentWord
        guard !numbersMode, dismissedWord != word else {
            suggestions = []
            return
        }
        if word.isEmpty {
            // Após espaço/pontuação: previsão de próxima palavra (sempre 3).
            suggestions = currentText.hasSuffix("?")
                ? ["sim", "não", "obrigado"] : ["eu", "você", "não"]
            return
        }
        guard word.count >= 2 else {
            suggestions = ["eu", "você", "não"].filter { $0 != word }
            return
        }
        suggestions = AutocorrectPT.suggestions(for: word, learned: learnedWords)
            .map { cased($0, like: word) }
    }

    private func cased(_ s: String, like word: String) -> String {
        guard word.first?.isUppercase == true, let f = s.first else { return s }
        return f.uppercased() + s.dropFirst()
    }

    /// Toque numa sugestão: troca a palavra atual por ela + espaço.
    func applySuggestion(_ suggestion: String) {
        let word = currentWord
        keyFeedback()
        for _ in word { proxy()?.deleteBackward() }
        proxy()?.insertText(suggestion + " ")
        dismissedWord = nil
        lastCorrection = nil
        refreshFromProxy()
    }

    /// Toque na palavra original (aspas): mantém como está.
    func keepCurrentWord() {
        keyFeedback()
        dismissedWord = currentWord
        suggestions = []
    }

    /// Shift estilo iPhone: toque = maiúscula 1x, toque duplo = caps.
    func toggleShift() {
        keyFeedback()
        let now = Date()
        if capsLock {
            capsLock = false; shifted = false
        } else if let last = lastShiftTap, now.timeIntervalSince(last) < 0.35 {
            capsLock = true; shifted = true
        } else {
            shifted.toggle()
        }
        lastShiftTap = now
    }

    /// Toque: apaga exatamente 1. Segurar: repete só após 0,5s.
    func backspacePressBegan() {
        guard !backspacePressing else { return }
        backspacePressing = true
        keyFeedback()
        backspace()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.backspacePressing else { return }
            self.backspaceTimer = Timer.scheduledTimer(
                withTimeInterval: 0.09, repeats: true) { [weak self] _ in
                self?.backspace()
            }
        }
        backspaceDelay = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5, execute: work)
    }

    func backspacePressEnded() {
        backspacePressing = false
        backspaceDelay?.cancel(); backspaceDelay = nil
        backspaceTimer?.invalidate(); backspaceTimer = nil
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
    }

    func insert(_ s: String) {
        // Correção automática SÓ ao fechar a palavra (pontuação);
        // nunca durante a digitação da palavra.
        if [".", ",", "?", "!", ";", ":"].contains(s) {
            applyConfidentCorrection(delimiter: s)
        } else if s.count == 1, s.first?.isLetter == true {
            lastCorrection = nil // próxima palavra: janela encerrada
        }
        proxy()?.insertText(s)
        keyFeedback()
        if shifted && !capsLock { shifted = false }
        refreshFromProxy()
    }

    /// Troca automática recém-aplicada (E11-09/E12-11): original
    /// exato + alternativas ficam na barra para desfazer com 1 toque.
    /// Estado mínimo em memória: sem rede, sem persistência.
    struct LastCorrection {
        let original: String
        var applied: String
        let alternatives: [String]
        let delimiter: String
    }
    @Published var lastCorrection: LastCorrection?

    func backspace() {
        // Recuperação: apagar logo após a troca restaura o original
        // exato, preservando o delimitador (espaço/pontuação/Enter).
        if let lc = lastCorrection,
           currentText.hasSuffix(lc.applied + lc.delimiter) {
            for _ in (lc.applied + lc.delimiter) { proxy()?.deleteBackward() }
            proxy()?.insertText(lc.original + lc.delimiter)
            dismissedWord = lc.original
            lastCorrection = nil
            refreshFromProxy(); return
        }
        lastCorrection = nil
        proxy()?.deleteBackward()
        refreshFromProxy()
    }

    /// Toque no original da barra: desfaz a troca, preservando o
    /// texto exato digitado e o delimitador. Não troca de novo.
    func restoreOriginal() {
        guard let lc = lastCorrection,
              currentText.hasSuffix(lc.applied + lc.delimiter) else { return }
        keyFeedback()
        for _ in (lc.applied + lc.delimiter) { proxy()?.deleteBackward() }
        proxy()?.insertText(lc.original + lc.delimiter)
        dismissedWord = lc.original
        lastCorrection = nil
        refreshFromProxy()
    }

    /// Toque numa alternativa da barra: substitui a aplicada,
    /// mantendo delimitador e o original disponível p/ desfazer.
    func applyAlternative(_ alternative: String) {
        guard var lc = lastCorrection,
              currentText.hasSuffix(lc.applied + lc.delimiter) else { return }
        keyFeedback()
        for _ in (lc.applied + lc.delimiter) { proxy()?.deleteBackward() }
        proxy()?.insertText(alternative + lc.delimiter)
        lc.applied = alternative
        lastCorrection = lc
        refreshFromProxy()
    }

    /// Toque na aplicada (✓): confirma a troca e fecha a janela.
    func confirmCorrection() {
        keyFeedback()
        lastCorrection = nil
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
            refreshFromProxy()
            return
        }
        if applyConfidentCorrection(delimiter: " ") {
            keyFeedback()
            proxy()?.insertText(" ")
            refreshFromProxy()
            return
        }
        insert(" ")
    }
    /// Aplica correção confiante na palavra atual. True se trocou.
    /// Registra original exato + alternativas p/ a barra de
    /// recuperação (desfazer com 1 toque, E11-09/E12-11).
    @discardableResult
    private func applyConfidentCorrection(delimiter: String) -> Bool {
        let word = currentWord
        guard !numbersMode, !word.isEmpty, dismissedWord != word,
              let fix = AutocorrectPT.confidentCorrection(
                for: word, learned: learnedWords) else { return false }
        for _ in word { proxy()?.deleteBackward() }
        let applied = cased(fix, like: word)
        proxy()?.insertText(applied)
        let alternatives = AutocorrectPT
            .suggestions(for: word, learned: learnedWords, limit: 3)
            .map { cased($0, like: word) }
            .filter { $0 != applied && $0 != word }
        lastCorrection = LastCorrection(
            original: word, applied: applied,
            alternatives: Array(alternatives.prefix(2)),
            delimiter: delimiter)
        return true
    }

    func newline() {
        applyConfidentCorrection(delimiter: "\n")
        insert("\n")
    }

    /// Toque na barra: apaga a frase PT e escreve a tradução EN.
    func replaceWithTranslation() {
        let sentence = currentSentence
        guard !sentence.isEmpty, !translation.isEmpty,
              sentence.lowercased() != translation.lowercased() else { return }
        // Apaga só o trecho da frase atual (sem comer o "." anterior).
        // Apaga exatamente a frase exibida (com pontuação), nada além.
        let segment = currentText.hasSuffix(sentence) ? sentence
            : String(currentText.suffix(sentence.count))
        for _ in segment { proxy()?.deleteBackward() }
        proxy()?.insertText(translation)
        refreshFromProxy()
    }

    /// Toque numa palavra da frase: mostra significado e salva.
    func tapWord(_ pt: String) {
        let en = LocalDictionary.translateWord(pt, slangMode: slangMode)
            ?? LocalDictionary.translate(pt, slangMode: slangMode)
        selectedWord = (pt, en)
        VocabStore.add(wordPT: pt.lowercased(), wordEN: en,
                       sentencePT: currentSentence,
                       sentenceEN: translation)
        savedFlash = pt.lowercased()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
            if self?.savedFlash == pt.lowercased() { self?.savedFlash = nil }
        }
    }

    func speakTranslation() {
        // Com "?" a tradução continua; se estiver vazia, recalcula.
        if translation.isEmpty { updateLocalTranslation() }
        guard !translation.isEmpty else { return }
        let utterance = AVSpeechUtterance(string: translation)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.92
        speech.stopSpeaking(at: .immediate)
        speech.speak(utterance)
    }

    func speakWord(_ en: String) {
        let utterance = AVSpeechUtterance(string: en)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        speech.speak(utterance)
    }
}
