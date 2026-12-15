import SwiftUI
#if canImport(Translation)
import Translation
#endif

/// Visual Nash Ω: roxo/azul/rosa no escuro, teclas grandes (iPhone).
struct KeyboardView: View {
    @ObservedObject var model: KeyboardModel

    private let bg = Color(red: 0.05, green: 0.03, blue: 0.10)
    private let keyBg = Color(red: 0.16, green: 0.12, blue: 0.28)
    private let accent = Color(red: 0.85, green: 0.30, blue: 0.75)
    private let blue = Color(red: 0.30, green: 0.55, blue: 1.0)

    var body: some View {
        Group {
            if #available(iOS 18.0, *) {
                keyboardContent.modifier(SystemTranslation(model: model))
            } else {
                keyboardContent
            }
        }
    }

    private var keyboardContent: some View {
        VStack(spacing: 6) {
            translationBar
            if let sel = model.selectedWord {
                wordChip(sel)
            }
            keys
            bottomRow
        }
        .padding(.horizontal, 4)
        .padding(.vertical, 6)
        .background(bg)
    }

    // MARK: Barra de tradução ao vivo
    private var translationBar: some View {
        HStack(spacing: 8) {
            Text(model.slangMode ? "♪" : "EN")
                .font(.caption.bold())
                .foregroundColor(accent)
                .onTapGesture { model.slangMode.toggle(); model.updateLocalTranslation() }

            if model.translation.isEmpty {
                Text("Digite em português…")
                    .font(.subheadline)
                    .foregroundColor(.white.opacity(0.45))
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                // Palavras tocáveis da frase PT (salva vocabulário)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 4) {
                        ForEach(Array(model.currentSentence
                            .split(separator: " ").map(String.init).enumerated()),
                                id: \.offset) { _, word in
                            Text(word)
                                .font(.caption)
                                .foregroundColor(model.savedFlash == word.lowercased()
                                    ? .green : .white.opacity(0.65))
                                .padding(.horizontal, 5).padding(.vertical, 2)
                                .background(Color.white.opacity(0.08))
                                .cornerRadius(6)
                                .onTapGesture { model.tapWord(word) }
                        }
                    }
                }
                .frame(maxWidth: 120)

                Text(model.translation)
                    .font(.subheadline.bold())
                    .foregroundColor(.white)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                    .onTapGesture { model.replaceWithTranslation() }
            }

            Button(action: model.speakTranslation) {
                Image(systemName: "speaker.wave.2.fill")
                    .foregroundColor(blue)
            }
            .disabled(model.translation.isEmpty)

            if model.translationIsLocal && !model.translation.isEmpty {
                Text("local")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.4))
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(
            LinearGradient(colors: [Color(red: 0.25, green: 0.10, blue: 0.45),
                                    Color(red: 0.10, green: 0.15, blue: 0.45)],
                           startPoint: .leading, endPoint: .trailing)
        )
        .cornerRadius(12)
    }

    private func wordChip(_ sel: (pt: String, en: String)) -> some View {
        HStack(spacing: 8) {
            Text(sel.pt).bold().foregroundColor(.white)
            Image(systemName: "arrow.right").foregroundColor(accent)
            Text(sel.en).foregroundColor(blue)
            Button { model.speakWord(sel.en) } label: {
                Image(systemName: "speaker.wave.2").foregroundColor(blue)
            }
            Text("salvo ✓").font(.caption).foregroundColor(.green)
            Spacer()
            Button { model.selectedWord = nil } label: {
                Image(systemName: "xmark.circle.fill")
                    .foregroundColor(.white.opacity(0.5))
            }
        }
        .font(.subheadline)
        .padding(.horizontal, 10).padding(.vertical, 6)
        .background(Color.white.opacity(0.07))
        .cornerRadius(10)
    }

    // MARK: Teclas
    private var rows: [[String]] {
        if model.numbersMode {
            return [["1","2","3","4","5","6","7","8","9","0"],
                    ["-","/",":",";","(",")","$","&","@","\""],
                    [".",",","?","!","'","#","%","*","+","="]]
        }
        return [["q","w","e","r","t","y","u","i","o","p"],
                ["a","s","d","f","g","h","j","k","l","ç"],
                ["z","x","c","v","b","n","m"]]
    }

    private var keys: some View {
        VStack(spacing: 6) {
            ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                HStack(spacing: 5) {
                    if index == 2 && !model.numbersMode {
                        specialKey(model.capsLock ? "⇪" : "⇧", width: 44) {
                            if model.shifted { model.capsLock = true }
                            model.shifted.toggle()
                            if !model.shifted { model.capsLock = false }
                        }
                    }
                    ForEach(row, id: \.self) { key in
                        letterKey(key)
                    }
                    if index == 2 {
                        specialKey("⌫", width: 44) { model.backspace() }
                    }
                }
            }
        }
    }

    private func letterKey(_ key: String) -> some View {
        let label = (model.shifted || model.capsLock) ? key.uppercased() : key
        return Button {
            model.insert(label)
        } label: {
            Text(label)
                .font(.system(size: 20))
                .foregroundColor(.white)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(keyBg)
                .cornerRadius(8)
        }
        .buttonStyle(.plain)
        .contextMenu {
            // Acentos segurando a tecla
            ForEach(accents(for: key), id: \.self) { accented in
                Button(accented) { model.insert(accented) }
            }
        }
    }

    private func accents(for key: String) -> [String] {
        switch key {
        case "a": return ["á","à","â","ã"]
        case "e": return ["é","ê"]
        case "i": return ["í"]
        case "o": return ["ó","ô","õ"]
        case "u": return ["ú"]
        case "c": return ["ç"]
        default: return []
        }
    }

    private func specialKey(_ label: String, width: CGFloat,
                            action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(label)
                .font(.system(size: 17))
                .foregroundColor(.white)
                .frame(width: width, height: 44)
                .background(Color.white.opacity(0.14))
                .cornerRadius(8)
        }
        .buttonStyle(.plain)
    }

    private var bottomRow: some View {
        HStack(spacing: 5) {
            specialKey(model.numbersMode ? "ABC" : "123", width: 52) {
                model.numbersMode.toggle()
            }
            if model.needsGlobe {
                specialKey("🌐", width: 44) { model.onNextKeyboard() }
            }
            Button { model.space() } label: {
                Text("espaço")
                    .font(.subheadline)
                    .foregroundColor(.white.opacity(0.8))
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .background(keyBg)
                    .cornerRadius(8)
            }
            .buttonStyle(.plain)
            specialKey(".", width: 40) { model.insert(". ") }
            Button { model.newline() } label: {
                Text("retorno")
                    .font(.subheadline.bold())
                    .foregroundColor(.white)
                    .frame(width: 76, height: 44)
                    .background(accent.opacity(0.85))
                    .cornerRadius(8)
            }
            .buttonStyle(.plain)
        }
    }
}

/// Apple Translation dentro de uma extensão de teclado exige iOS 18+.
/// No iOS 17.4–17.x, o teclado permanece funcional com o dicionário local.
@available(iOS 18.0, *)
private struct SystemTranslation: ViewModifier {
    @ObservedObject var model: KeyboardModel

    func body(content: Content) -> some View {
        #if canImport(Translation)
        content.translationTask(
                source: Locale.Language(identifier: "pt-BR"),
                target: Locale.Language(identifier: "en-US")
            ) { session in
                // Traduz a frase atual sempre que ela muda.
                var last = ""
                while !Task.isCancelled {
                    let sentence = await MainActor.run { model.currentSentence }
                    if sentence != last, !sentence.isEmpty {
                        last = sentence
                        if let response = try? await session.translate(sentence) {
                            let text = response.targetText
                            await MainActor.run {
                                // Só aplica se a frase não mudou no caminho.
                                if model.currentSentence == sentence {
                                    model.applySystemTranslation(text)
                                }
                            }
                        }
                    }
                    try? await Task.sleep(nanoseconds: 350_000_000)
                }
            }
        #else
        content
        #endif
    }
}
