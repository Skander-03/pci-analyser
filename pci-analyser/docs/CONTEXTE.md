# Contexte métier

## Le PCI, une ressource contrainte

Chaque cellule d'un réseau mobile diffuse en permanence un identifiant appelé **PCI** (Physical Cell Identity). C'est ce qui permet à un téléphone de reconnaître et distinguer les cellules autour de lui, avant même de s'y connecter.

Le nombre de PCI disponibles est limité :
- **0 à 503** en 4G LTE
- **0 à 1007** en 5G NR

Un réseau réel compte bien plus de cellules que de PCI disponibles — les mêmes valeurs doivent donc être réutilisées à plusieurs endroits, ce qui peut créer des conflits si c'est mal fait.

## Composition du PCI

Le PCI suit la formule :

```
PCI = 3 × N_ID(1) + N_ID(2)
```

- **N_ID(2)** (0, 1 ou 2 — le "modulo 3") est porté par le signal **PSS** (Primary Synchronization Signal), la toute première chose qu'un téléphone détecte en cherchant une cellule.
- **N_ID(1)** est porté par le signal **SSS** (Secondary Synchronization Signal), lu juste après le PSS.

En combinant PSS puis SSS, le téléphone reconstitue le PCI complet de la cellule.

## Les 3 types de conflits détectés par l'outil

| Type | Définition | Conséquence |
|---|---|---|
| **Collision** | Deux cellules voisines utilisent le même PCI | Le téléphone ne peut plus les différencier → dégradation QoS, drop calls, échec de connexion |
| **Confusion** | Une cellule a deux voisines différentes avec le même PCI | Le réseau ne sait pas vers laquelle basculer lors d'un handover → coupure/échec |
| **Conflit de modulo** | Deux secteurs du même site, physiquement proches ou en recouvrement, partagent le même groupe de modulo 3 sans avoir le même PCI | Interférence entre leurs signaux de synchronisation dans la zone de recouvrement → dégradation de la qualité de réception, mesures de voisinage moins fiables |

## Les deux options de résolution

Pour chaque conflit détecté, deux solutions sont possibles :

1. **Changer le PCI** d'un des sites/secteurs concernés — l'outil propose des candidats sûrs (les plus éloignés géographiquement, en excluant les PCI déjà utilisés par les voisins directs et indirects).
2. **Supprimer le lien de voisinage** entre les deux sites, si celui-ci n'est pas réellement nécessaire — l'outil vérifie la distance et l'existence de sites intermédiaires pour juger de la faisabilité.

Voir [MODULES.md](MODULES.md) pour le détail algorithmique de ce moteur de recommandation.
