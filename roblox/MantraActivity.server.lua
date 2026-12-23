--[[
	Mantra activity tracking
	------------------------
	1. Put this Script in ServerScriptService.
	2. Replace the CONFIG block with the one from your workspace:
	   Settings → Activity tracking (it includes your game key).
	3. Game Settings → Security → turn on "Allow HTTP Requests".

	When a staff member (group rank >= MIN_RANK) leaves, or the server shuts down,
	their time in this server is sent to Mantra.

	It also tells Mantra which staff are in this server right now, for the "In game" page.
	Use the same script and the same CONFIG in every game: your main game, training center
	and application center. Players who aren't staff are only counted, never named.
]]

local CONFIG = {
	GAME_KEY = "paste-your-game-key-here",
	API_URL = "https://YOUR-PROJECT.supabase.co/rest/v1/rpc/mantra_log_activity",
	API_KEY = "your-publishable-key",
	GROUP_ID = 0,
	MIN_RANK = 1,
}

local MIN_SESSION_SECONDS = 60
local PRESENCE_SECONDS = 45 -- how often "who's in game" is refreshed

local Players = game:GetService("Players")
local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")

local joinedAt: { [number]: number } = {}

local function iso(t: number): string
	return DateTime.fromUnixTimestamp(t):ToIsoDate()
end

local function send(player: Player, startedAt: number, endedAt: number)
	if endedAt - startedAt < MIN_SESSION_SECONDS then
		return
	end
	local body = HttpService:JSONEncode({
		p_key = CONFIG.GAME_KEY,
		p_roblox_user_id = player.UserId,
		p_username = player.Name,
		p_started = iso(startedAt),
		p_ended = iso(endedAt),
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
		warn(("[Mantra] Could not log activity for %s (attempt %d): %s"):format(
			player.Name,
			attempt,
			ok and (result.StatusCode .. " " .. result.Body) or tostring(result)
		))
		task.wait(2 * attempt)
	end
end

local function isStaff(player: Player): boolean
	if CONFIG.GROUP_ID == 0 then
		return true
	end
	local ok, rank = pcall(player.GetRankInGroup, player, CONFIG.GROUP_ID)
	return ok and rank >= CONFIG.MIN_RANK
end

Players.PlayerAdded:Connect(function(player)
	if isStaff(player) then
		joinedAt[player.UserId] = os.time()
	end
end)

Players.PlayerRemoving:Connect(function(player)
	local started = joinedAt[player.UserId]
	joinedAt[player.UserId] = nil
	if started then
		send(player, started, os.time())
	end
end)

-- Who's in game ------------------------------------------------------------
local PRESENCE_URL = string.gsub(CONFIG.API_URL, "mantra_log_activity$", "mantra_game_presence")
local placeName = "Roblox game"

local function sendPresence(total: number)
	if RunService:IsStudio() or game.JobId == "" then
		return
	end
	local staff = {}
	for userId in joinedAt do
		table.insert(staff, tostring(userId))
	end
	pcall(function()
		return HttpService:RequestAsync({
			Url = PRESENCE_URL,
			Method = "POST",
			Headers = {
				["Content-Type"] = "application/json",
				["apikey"] = CONFIG.API_KEY,
			},
			Body = HttpService:JSONEncode({
				p_key = CONFIG.GAME_KEY,
				p_universe = game.GameId,
				p_place = game.PlaceId,
				p_name = placeName,
				p_server = game.JobId,
				p_total = total,
				p_players = staff,
				p_private = game.PrivateServerId ~= "",
			}),
		})
	end)
end

task.spawn(function()
	local ok, info = pcall(function()
		return game:GetService("MarketplaceService"):GetProductInfo(game.PlaceId)
	end)
	if ok and info and info.Name then
		placeName = info.Name
	end
	task.wait(5)
	while true do
		sendPresence(#Players:GetPlayers())
		task.wait(PRESENCE_SECONDS)
	end
end)

game:BindToClose(function()
	if RunService:IsStudio() then
		return
	end
	task.spawn(sendPresence, 0)
	local now = os.time()
	local threads = {}
	for _, player in Players:GetPlayers() do
		local started = joinedAt[player.UserId]
		if started then
			joinedAt[player.UserId] = nil
			table.insert(threads, task.spawn(send, player, started, now))
		end
	end
	task.wait(math.min(25, 2 + #threads))
end)

-- Players who were already in the server when this script started.
for _, player in Players:GetPlayers() do
	if isStaff(player) then
		joinedAt[player.UserId] = os.time()
	end
end
