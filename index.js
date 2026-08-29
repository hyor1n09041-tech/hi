const express = require('express');
const app = express();

app.get('/', (req, res) => res.send('Bot is alive!'));
app.listen(3000, () => console.log('Server is ready.'));

const { Client, GatewayIntentBits, EmbedBuilder, REST, Routes, SlashCommandBuilder } = require('discord.js');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMembers
    ]
});

// -------------------------------------------------------------
// [필수 입력 1] 로그 채널 ID (따옴표 안에 숫자만 넣기)
const LOG_CHANNEL_ID = '1539122844376764481';
// -------------------------------------------------------------

const userPoints = new Map();       
const voiceJoinTimes = new Map();   
const userMessageCounts = new Map(); 

// 포인트 적립 및 로그 임베드 전송 함수
async function addPointsAndLog(guild, user, member, amount, reason) {
    const currentPoint = userPoints.get(user.id) || 0;
    const newPoint = currentPoint + amount;
    userPoints.set(user.id, newPoint);

    console.log(`[포인트 적립 성공] ${user.tag} (+${amount}pt) - 현재: ${newPoint}pt`);

    if (!LOG_CHANNEL_ID || LOG_CHANNEL_ID === '1539122844376764481') {
        console.log('[알림] LOG_CHANNEL_ID가 설정되지 않아 임베드를 보내지 않습니다.');
        return;
    }

    try {
        // 캐시 대신 fetch로 채널을 직접 조회합니다.
        const logChannel = await guild.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
        if (!logChannel) {
            console.error(`[오류] ID가 ${LOG_CHANNEL_ID} 인 채널을 찾을 수 없습니다. 채널 ID와 봇 권한을 확인해 주세요.`);
            return;
        }

        const nickname = member?.nickname || user.globalName || user.username;

        const logEmbed = new EmbedBuilder()
            .setColor(0xFFFFFF)
            .setTitle('포인트 지급')
            .setThumbnail(user.displayAvatarURL())
            .addFields(
                { name: '대상 유저', value: `${user.username} (${nickname})`, inline: true },
                { name: '지급 포인트', value: `+${amount} pt`, inline: true },
                { name: '누적 포인트', value: `${newPoint} pt`, inline: true },
                { name: '지급 사유', value: reason, inline: false }
            )
            .setTimestamp();

        await logChannel.send({ embeds: [logEmbed] });
        console.log('[로그 전송 성공] 채널에 임베드를 전송했습니다.');
    } catch (error) {
        console.error('로그 전송 중 오류 발생:', error);
    }
}

const commands = [
    new SlashCommandBuilder()
        .setName('프로필')
        .setDescription('디스코드 프로필과 적립된 포인트를 확인합니다')
].map(command => command.toJSON());

client.once('ready', async () => {
    console.log(`성공적으로 로그인했습니다: ${client.user.tag}`);

    // [필수 입력 2] 봇 토큰 입력
    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    try {
        await rest.put(
            Routes.applicationCommands(client.user.id),
            { body: commands }
        );
        console.log('슬래시 명령어(/프로필) 등록 완료.');
    } catch (error) {
        console.error('명령어 등록 중 오류:', error);
    }

    // 통화방 30분 마다 포인트 지급 (1분마다 체크)
    setInterval(() => {
        const now = Date.now();
        voiceJoinTimes.forEach(async (data, userId) => {
            const timeDiff = now - data.joinTime;
            if (timeDiff >= 30 * 60 * 1000) {
                const guild = client.guilds.cache.get(data.guildId);
                if (guild) {
                    try {
                        const member = await guild.members.fetch(userId);
                        await addPointsAndLog(guild, member.user, member, 50, '음성 채널 30분 이용');
                    } catch (e) {
                        console.error('유저 정보 페치 실패:', e);
                    }
                }
                voiceJoinTimes.set(userId, { ...data, joinTime: now });
            }
        });
    }, 60 * 1000); 
});

// 메시지 작성 시 포인트 적립
client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;

    const userId = message.author.id;
    const count = (userMessageCounts.get(userId) || 0) + 1;
    userMessageCounts.set(userId, count);

    // 채팅 10개마다 30포인트 지급
    if (count % 10 === 0) {
        await addPointsAndLog(message.guild, message.author, message.member, 30, '채팅 10회 작성');
    }
});

// 통화방 입/퇴장 감지
client.on('voiceStateUpdate', (oldState, newState) => {
    const userId = newState.member.id;

    if (!oldState.channelId && newState.channelId) {
        voiceJoinTimes.set(userId, {
            joinTime: Date.now(),
            guildId: newState.guild.id
        });
    } else if (oldState.channelId && !newState.channelId) {
        voiceJoinTimes.delete(userId);
    }
});

// /프로필 명령어 응답
client.on('interactionCreate', async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === '프로필') {
        const user = interaction.user;
        const member = interaction.member;
        const points = userPoints.get(user.id) || 0;

        const nickname = member.nickname || user.globalName || user.username;

        const embed = new EmbedBuilder()
            .setColor(0xFFFFFF)
            .setTitle('유저 프로필 정보')
            .setThumbnail(user.displayAvatarURL())
            .addFields(
                { name: '사용자 정보', value: `${user.username} (${nickname})`, inline: false },
                { name: '지급된 포인트 ', value: `${points} pt`, inline: false }
            )
            .setTimestamp();

        await interaction.reply({ embeds: [embed] });
    }
});

// [필수 입력 3] 봇 토큰 입력
client.login(process.env.DISCORD_TOKEN);
