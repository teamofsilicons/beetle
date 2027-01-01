import Foundation

// What only the Mac asks of Beetle.
extension Api {
    /// The last thing said as Beetle quits: waited for here, a second at most.
    func goodbye(_ path: String, _ body: JSON) {
        var req = URLRequest(url: url(path))
        req.httpMethod = "POST"
        req.httpBody = body.data
        req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        dress(&req)
        let said = DispatchSemaphore(value: 0)
        http.dataTask(with: req) { _, _, _ in said.signal() }.resume()
        _ = said.wait(timeout: .now() + 1)
    }

    /// Bytes as they are, for a part of a file on its way (Computer/ThisMac.swift).
    func raw(_ method: String, _ path: String, _ body: Data) async throws -> JSON {
        var req = uploadRequest(path, mime: "application/octet-stream", name: "part", method: method)
        dress(&req)
        do {
            let (data, res) = try await transfers.upload(for: req, from: body)
            return try read(data, res, req)
        } catch let e as ApiError { throw e } catch { if error is CancellationError || (error as? URLError)?.code == .cancelled { throw CancellationError() }; throw ApiError.unreachable }
    }
}
