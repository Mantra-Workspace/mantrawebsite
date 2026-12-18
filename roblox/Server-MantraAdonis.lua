--[[
	Mantra × Adonis: send every Adonis admin command to your Mantra workspace
	-----------------------------------------------------------------------
	1. In your game, open Adonis_Loader → Config → Plugins.
	2. Add a ModuleScript there named exactly:  Server-MantraAdonis
	   (the "Server-" start tells Adonis to load it on the server).
	3. Paste this whole file into it, then replace the CONFIG block with the one from your
	   workspace: In-game commands → Setup (it includes your game key).
	4. Game Settings → Security → turn on "Allow HTTP Requests".

	Mantra decides what reaches Discord (which ranks and which commands), so you can change
	that on the dashboard without touching the game again.
]]

local CONFIG = {
	GAME_KEY = "paste-your-game-key-here",
	API_URL = "https://YOUR-PROJECT.supabase.co/rest/v1/rpc/mantra_log_adonis",
	API_KEY = "your-publishable-key",
	GROUP_ID = 0,
}

return function(Vargs)
	local server, service = Vargs.Server, Vargs.Service
	local HttpService = game:GetService("HttpService")

	local function rankOf(player)
		if CONFIG.GROUP_ID == 0 then
			return nil
		end
		local ok, rank = pcall(function()
			return player:GetRankInGroup(CONFIG.GROUP_ID)
		end)
		return ok and rank or nil
	end

	local function levelOf(player)
		local ok, level = pcall(function()
			return server.Admin.GetLevel(player)
		end)
		return ok and level or nil
	end

	local function send(player, command, args, message)
		if typeof(player) ~= "Instance" or not player:IsA("Player") then
			return -- commands run by the server itself
		end
		task.spawn(function()
			local body = HttpService:JSONEncode({
				p_key = CONFIG.GAME_KEY,
				p_user_id = player.UserId,
				p_username = player.Name,
				p_rank = rankOf(player),
				p_admin_level = levelOf(player),
				p_command = tostring(command or "?"),
				p_args = args,
				p_message = message,
				p_server = game.JobId,
				p_place = game.PlaceId,
			})
			for attempt = 1, 3 do
				local ok, result = pcall(function()
					return HttpService:RequestAsync({
						Url = CONFIG.API_URL,
						Method = "POST",
						Headers = {
							["Content-Type"] = "application/json",
							["apikey"] = CONFIG.API_KEY,
						},
						Body = body,
					})
				end)
				if ok and result.Success then
					return
				end
				if attempt == 3 then
					warn("[Mantra] Could not log an Adonis command:", ok and result.StatusCode or result)
				end
				task.wait(attempt * 2)
			end
		end)
	end

	-- The command's main name, like "kick", from Adonis's command table.
	local function nameOf(data)
		local cmd = data.Command
		if type(cmd) == "table" and type(cmd.Commands) == "table" and cmd.Commands[1] then
			return string.lower(cmd.Commands[1])
		end
		if type(data.Matched) == "string" then
			return string.lower((string.gsub(data.Matched, "^%p+", "")))
		end
		return "?"
	end

	local function argsOf(data)
		if type(data.Args) ~= "table" then
			return nil
		end
		local parts = {}
		for _, a in ipairs(data.Args) do
			table.insert(parts, tostring(a))
		end
		return table.concat(parts, " ")
	end

	if service.Events and service.Events.CommandRan then
		-- Current Adonis: fires once for every command that runs.
		service.Events.CommandRan:Connect(function(player, data)
			if type(data) ~= "table" then
				return
			end
			send(player, nameOf(data), argsOf(data), data.Message)
		end)
	elseif server.Logs and server.Logs.AddLog then
		-- Older Adonis: catch entries as they're written to its own command log.
		local addLog = server.Logs.AddLog
		server.Logs.AddLog = function(tab, log, ...)
			local result = addLog(tab, log, ...)
			pcall(function()
				local isCommands = tab == "Commands" or tab == server.Logs.Commands
				if isCommands and type(log) == "table" and log.Player then
					local text = tostring(log.Text or "")
					local command = string.match(text, "^%p*(%S+)") or "?"
					send(log.Player, string.lower(command), string.match(text, "^%S+%s+(.+)$"), text)
				end
			end)
			return result
		end
	else
		warn("[Mantra] This Adonis version has no command event, so commands won't be logged.")
	end
end
