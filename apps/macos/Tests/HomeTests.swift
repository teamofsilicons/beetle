import XCTest

/// Connecting an AI account.
final class HomeTests: XCTestCase {
    private func provider(_ text: String) -> Provider { Provider(JSON.parse(text)!) }

    func testSeveralWaysAreAskedAboutFirst() {
        let p = provider(#"""
        {"id":"opencode","plugin":"opencode","name":"OpenCode","known":false,"ready":true,"ways":[
          {"slot":"openrouter","method":"api_key","name":"OpenRouter API Key"},
          {"slot":"openai","method":"oauth","name":"OpenAI / Codex (OAuth)"},
          {"slot":"openai","method":"device_code","name":"OpenAI / Codex Device Code"},
          {"slot":"anthropic","method":"oauth","name":"Anthropic (OAuth)"},
          {"slot":"ollama","method":"local","name":"Local Ollama Server"}]}
        """#)
        // The code is the easier one of two ways to the same subscription. The order is Beetle's.
        XCTAssertEqual(p.choices.map(\.label), ["OpenRouter key", "ChatGPT subscription", "Anthropic", "Your own Ollama server"])
        XCTAssertEqual(p.choices.map(\.slot), ["openrouter", "openai", "anthropic", "ollama"])
        XCTAssertEqual(p.choices.map(\.site), [nil, "ChatGPT", "Anthropic", nil])
    }

    func testTheRestGoStraightToTheirSignIn() {
        XCTAssertEqual(provider(#"{"id":"claude","name":"Claude","known":true,"ways":[{"slot":"a","method":"oauth","name":"A"},{"slot":"b","method":"api_key","name":"B API Key"}]}"#).choices, [])
        XCTAssertEqual(provider(#"{"id":"pi","name":"Pi","known":false,"ways":[{"slot":"a","method":"api_key","name":"A API Key"}]}"#).choices, [])
        // A Beetle from before this names none.
        XCTAssertEqual(provider(#"{"id":"pi","name":"Pi","known":false}"#).choices, [])
    }
}
