#!/usr/bin/env python3
"""Genererar en liten SYNTETISK fixture i Tatoebas exportformat (inte riktig Tatoeba-data).

Används för att köra hela importkedjan (pair -> lemmatize -> rank -> cloze -> filter -> load) utan nätverk mot
tatoeba.org. Meningarna är skrivna för den här fixturen; författarnamnet är "fixture".
"""
import os

PAIRS = [
    ("Mañana tengo que levantarme temprano para el tren.", "Tomorrow I have to get up early for the train."),
    ("¿Sabes dónde está la estación de metro?", "Do you know where the metro station is?"),
    ("Quiero beber un vaso de agua fría.", "I want to drink a glass of cold water."),
    ("Mi hermana trabaja en un hospital grande.", "My sister works in a big hospital."),
    ("Ayer compramos pan y leche en el mercado.", "Yesterday we bought bread and milk at the market."),
    ("No puedo hablar ahora porque estoy conduciendo.", "I can't talk now because I'm driving."),
    ("Ella siempre llega tarde a las reuniones.", "She always arrives late to meetings."),
    ("El perro duerme debajo de la mesa.", "The dog sleeps under the table."),
    ("Necesito un libro nuevo para el viaje.", "I need a new book for the trip."),
    ("Los niños juegan en el parque todos los días.", "The children play in the park every day."),
    ("Prefiero el café sin azúcar, gracias.", "I prefer coffee without sugar, thanks."),
    ("Vivimos en una ciudad pequeña cerca del mar.", "We live in a small city near the sea."),
    ("Mi padre cocina muy bien los domingos.", "My father cooks very well on Sundays."),
    ("¿Puedes abrir la ventana, por favor?", "Can you open the window, please?"),
    ("Hoy hace mucho frío en la calle.", "It is very cold in the street today."),
    ("Ella escribe una carta a su abuela.", "She writes a letter to her grandmother."),
    ("Perdí las llaves de la casa otra vez.", "I lost the house keys again."),
    ("Vamos a cenar en un restaurante italiano.", "We are going to have dinner at an Italian restaurant."),
    ("El tren sale a las ocho de la mañana.", "The train leaves at eight in the morning."),
    ("Tengo una reunión importante con mi jefe.", "I have an important meeting with my boss."),
    ("Mi amigo estudia medicina en la universidad.", "My friend studies medicine at the university."),
    ("Siempre olvido el paraguas cuando llueve.", "I always forget the umbrella when it rains."),
    ("La película empieza dentro de diez minutos.", "The movie starts in ten minutes."),
    ("Quiero aprender a tocar la guitarra.", "I want to learn to play the guitar."),
    ("Ellos viven lejos de aquí, en otro país.", "They live far from here, in another country."),
    ("Dejé mi teléfono en la mesa de la cocina.", "I left my phone on the kitchen table."),
    ("Esta sopa está demasiado caliente para comer.", "This soup is too hot to eat."),
    ("Mi madre llama por teléfono cada semana.", "My mother calls every week."),
    ("El médico dice que debo dormir más horas.", "The doctor says I must sleep more hours."),
    ("Ayer vi a tu hermano en la biblioteca.", "Yesterday I saw your brother at the library."),
    ("Nunca he visitado un museo tan grande.", "I have never visited such a big museum."),
    ("Necesitamos más tiempo para terminar el trabajo.", "We need more time to finish the work."),
    ("La profesora explica la lección con paciencia.", "The teacher explains the lesson patiently."),
    ("Pienso que el examen será muy difícil.", "I think the exam will be very difficult."),
    ("Mis vecinos tienen un jardín lleno de flores.", "My neighbours have a garden full of flowers."),
    ("Me gusta caminar por la playa al atardecer.", "I like walking along the beach at sunset."),
    ("El autobús se detiene delante del banco.", "The bus stops in front of the bank."),
    ("Siempre pido la cuenta antes de salir.", "I always ask for the bill before leaving."),
    ("Ella compró un vestido azul para la fiesta.", "She bought a blue dress for the party."),
    ("Espero que mañana haga buen tiempo.", "I hope the weather is good tomorrow."),
    ("Cerramos la tienda a las nueve de la noche.", "We close the shop at nine in the evening."),
    ("¿Dónde has dejado mi bolsa negra?", "Where have you left my black bag?"),
    ("Debes beber más agua durante el día.", "You should drink more water during the day."),
    ("La reunión terminó antes de lo esperado.", "The meeting ended earlier than expected."),
    ("Mi abuelo cuenta historias muy divertidas.", "My grandfather tells very funny stories."),
    ("Vamos a viajar a la montaña en invierno.", "We are going to travel to the mountains in winter."),
    ("Ese camino lleva directamente al pueblo.", "That road leads straight to the village."),
    ("Quisiera reservar una habitación para dos noches.", "I would like to book a room for two nights."),
    ("Los precios subieron mucho este año.", "Prices went up a lot this year."),
    ("Escucho música mientras preparo la cena.", "I listen to music while I prepare dinner."),
    ("El viento fuerte rompió una rama del árbol.", "The strong wind broke a branch of the tree."),
    ("Tu hermana canta mejor que nadie aquí.", "Your sister sings better than anyone here."),
    ("Ella piensa mudarse a otra ciudad pronto.", "She plans to move to another city soon."),
    ("Necesito comprar zapatos nuevos para correr.", "I need to buy new shoes for running."),
    ("Todos los viernes cenamos en casa de mis padres.", "Every Friday we have dinner at my parents' house."),
    ("El niño tiene miedo de la oscuridad.", "The boy is afraid of the dark."),
    ("Me duele la cabeza desde esta mañana.", "My head has hurt since this morning."),
    ("Los turistas sacan fotos de la catedral antigua.", "The tourists take photos of the old cathedral."),
    ("Esta noche voy a ver una serie nueva.", "Tonight I'm going to watch a new series."),
    ("Mi coche está en el taller desde el lunes.", "My car has been in the garage since Monday."),
    ("¿Cuánto cuesta una entrada para el concierto?", "How much does a ticket for the concert cost?"),
    ("Ella no sabe cocinar pero aprende rápido.", "She doesn't know how to cook but learns fast."),
    ("El río cruza la ciudad de norte a sur.", "The river crosses the city from north to south."),
    ("Me encanta el olor del pan recién hecho.", "I love the smell of freshly baked bread."),
    ("Mis padres celebran su aniversario este sábado.", "My parents celebrate their anniversary this Saturday."),
    ("Prefiero viajar en tren que en avión.", "I prefer travelling by train than by plane."),
    ("El profesor nos dio mucha tarea hoy.", "The teacher gave us a lot of homework today."),
    ("Apagué la luz antes de salir de casa.", "I turned off the light before leaving the house."),
    ("Siempre guardo el dinero en un cajón.", "I always keep the money in a drawer."),
    ("Hay muchas personas esperando en la puerta.", "There are many people waiting at the door."),
    ("Mi hijo aprendió a nadar este verano.", "My son learned to swim this summer."),
    ("Dime qué quieres comer esta noche.", "Tell me what you want to eat tonight."),
    ("Ellos pintaron las paredes de color amarillo.", "They painted the walls yellow."),
    ("No encuentro mi cartera por ninguna parte.", "I can't find my wallet anywhere."),
]

# Cada mening får en extra, längre engelsk översättning så att "välj den kortaste" syns i fixturen.
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tatoeba")
os.makedirs(OUT, exist_ok=True)

with open(f"{OUT}/spa_sentences_detailed.tsv", "w", encoding="utf-8") as spa, \
     open(f"{OUT}/eng_sentences_detailed.tsv", "w", encoding="utf-8") as eng, \
     open(f"{OUT}/links.csv", "w", encoding="utf-8") as links:
    for i, (es, en) in enumerate(PAIRS):
        es_id, en_id, long_id = 100000 + i, 200000 + i, 300000 + i
        spa.write(f"{es_id}\tspa\t{es}\tfixture\t2020-01-01 00:00:00\t2020-01-01 00:00:00\n")
        eng.write(f"{en_id}\teng\t{en}\tfixture\t2020-01-01 00:00:00\t2020-01-01 00:00:00\n")
        eng.write(f"{long_id}\teng\t{en} (extra long alternative translation)\tfixture\t2020-01-01 00:00:00\t2020-01-01 00:00:00\n")
        links.write(f"{es_id}\t{en_id}\n{es_id}\t{long_id}\n{en_id}\t{es_id}\n")
print(f"{len(PAIRS)} par -> {OUT}")
