import Foundation

enum CreativeMode:String,Codable,CaseIterable {
    case assistant,partner,director
    var title:String {
        switch self{
        case .assistant:return "Assistant"
        case .partner:return "Design Partner"
        case .director:return "Creative Director"
        }
    }
}
struct CreativeChoice {
    let context:String
    let project:Bool
    let mode:CreativeMode?
}

// This trial accepts an enum, never editor text, a URL, project rules or pixels.
enum ReviewRole:String,Codable,CaseIterable {
    case manual,position,color
    var title:String {
        switch self {
        case .manual:return "Manual comparison"
        case .position:return "Position reviewer"
        case .color:return "Color reviewer"
        }
    }
    var input:String {
        switch self {
        case .manual:return ""
        case .position:return "One label starts at x=64, y=40. Move it 12 px right. Draft says x=88, y=40. Which x should replace 88?"
        case .color:return "Only the label changes to #155560. Body stays #FFFFFF. Draft sets the label to #155566. What label color is correct?"
        }
    }
    var expected:String {self == .position ? "76":"#155560"}
    static func effective(_ personal:Self?,_ project:Self?,_ trial:Self?)->Self {
        trial ?? project ?? personal ?? .manual
    }
}
private final class LocalOnly:NSObject,URLSessionTaskDelegate {
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,
                    newRequest request:URLRequest,completionHandler:@escaping (URLRequest?)->Void){completionHandler(nil)}
}
enum SyntheticReview {
    static let model="Qwen4-35B-A3B-Cloudroom"
    enum Failure:Error {case unavailable,unsupported,unexpected,disagreement}
    struct Result {let answer:String;let correct:Bool;let milliseconds:Int}
    // Only enum values accepted here. The local engine can prioritize measured
    // issues. It cannot invent a measurement or send an editing command.
    static let allowed:Set<String>=["crop","contrast","fit","spacing","type","repair","edge"]
    static func rankRequest(_ flags:[String],_ mode:CreativeMode)throws->[String:Any]{
        guard mode != .assistant,flags.count>=2,flags.count<=allowed.count,
              Set(flags).count==flags.count,Set(flags).isSubset(of:allowed) else{throw Failure.unsupported}
        let rubric=mode == .director ? "Prioritize visual hierarchy and clarity of the main message." : "Prioritize legibility and preventing accidental damage."
        let messages=[["role":"system","content":"Choose the first design issue to inspect from the provided list. "+rubric+" Return only the JSON object."],
                      ["role":"user","content":flags.joined(separator:", ")]]
        let schema:[String:Any]=["type":"object","properties":["pick":["type":"string","enum":flags] as [String:Any]],
                                 "required":["pick"],"additionalProperties":false]
        let format:[String:Any]=["type":"json_schema","json_schema":["name":"design_priority","strict":true,"schema":schema] as [String:Any]]
        return ["model":model,"messages":messages,"temperature":0,"max_tokens":48,"stream":false,"response_format":format]
    }
    static func decodeRank(_ text:String,allowed flags:[String])throws->String{
        guard text.utf8.count<=192,
              let object=try JSONSerialization.jsonObject(with:Data(text.utf8)) as? [String:String],
              object.count==1,let key=object["pick"],allowed.contains(key),flags.contains(key)
        else {throw Failure.unexpected}
        return key
    }
    static func rank(_ flags:[String],_ mode:CreativeMode) async throws -> String{
        let body=try rankRequest(flags,mode)
        let response=try await complete(body)
        return try decodeRank(response,allowed:flags)
    }
    // A choice that follows list position is not a recommendation.
    // Never send a second request after a cancellation or invalid first pick.
    static func confirmedRank(_ flags:[String],_ mode:CreativeMode,
        using choose:([String],CreativeMode) async throws -> String = rank) async throws -> String {
        _ = try rankRequest(flags,mode)
        try Task.checkCancellation()
        let first=try await choose(flags,mode)
        try Task.checkCancellation()
        guard flags.contains(first) else{throw Failure.unexpected}
        let second=try await choose(Array(flags.reversed()),mode)
        try Task.checkCancellation()
        guard flags.contains(second) else{throw Failure.unexpected}
        guard first==second else{throw Failure.disagreement}
        return first
    }
    static func run(_ role:ReviewRole,kind:String="text") async throws -> Result {
        guard role != .manual,kind=="text" else{throw Failure.unsupported}
        let messages=[["role":"system","content":"Audit one synthetic edit. Return only the corrected value with no explanation, units or markup."],
                      ["role":"user","content":role.input]]
        let start=Date()
        let answer=try await complete(["model":model,"messages":messages,"temperature":0,"max_tokens":32,"stream":false])
        return Result(answer:answer,correct:answer.uppercased()==role.expected,milliseconds:Int(Date().timeIntervalSince(start)*1000))
    }
    private static func complete(_ body:[String:Any]) async throws -> String {
        let cfg=URLSessionConfiguration.ephemeral
        cfg.urlCache=nil;cfg.httpCookieStorage=nil;cfg.urlCredentialStorage=nil
        cfg.connectionProxyDictionary=[:];cfg.timeoutIntervalForResource=38
        let session=URLSession(configuration:cfg,delegate:LocalOnly(),delegateQueue:nil)
        defer{session.invalidateAndCancel()}
        func read(_ path:String,body:[String:Any]?=nil) async throws -> [String:Any] {
            try Task.checkCancellation()
            var request=URLRequest(url:URL(string:"http://127.0.0.1:54974/v1/"+path)!)
            request.timeoutInterval=body==nil ? 3:35
            if let body {
                request.httpMethod="POST";request.setValue("application/json",forHTTPHeaderField:"Content-Type")
                request.httpBody=try JSONSerialization.data(withJSONObject:body)
            }
            let (data,response)=try await session.data(for:request)
            guard (response as? HTTPURLResponse)?.statusCode==200,data.count<65536,
                  let obj=try JSONSerialization.jsonObject(with:data) as? [String:Any] else{throw Failure.unavailable}
            return obj
        }
        let listing=try await read("models")
        guard let models=listing["data"] as? [[String:Any]],models.contains(where:{$0["id"] as? String==model}) else{throw Failure.unavailable}
        let reply=try await read("chat/completions",body:body)
        try Task.checkCancellation()
        guard reply["model"] as? String==model,let choices=reply["choices"] as? [[String:Any]],
              let message=choices.first?["message"] as? [String:Any],let text=message["content"] as? String,
              text.utf8.count<256 else{throw Failure.unexpected}
        guard choices.first?["finish_reason"] as? String == "stop" else{throw Failure.unexpected}
        return text.trimmingCharacters(in:.whitespacesAndNewlines)
    }
}
